import ARKit
import CoreImage
import ImageIO
import UIKit
import simd

/// Everything a measurement needs from one ARFrame, copied out right away so the
/// frame itself is never kept (ARKit stalls when frames are retained).
struct Snapshot {
    let jpeg: Data
    let image: UIImage
    let imageSize: SIMD2<Float>        // capturedImage, landscape (sensor) pixels
    let intrinsics: simd_float3x3      // for imageSize
    let cameraTransform: simd_float4x4 // camera to world, sensor orientation
    let depth: [Float]?                // meters, row major, depthW x depthH
    let confidence: [UInt8]?
    let depthW: Int
    let depthH: Int
    let floorY: Float?
}

enum Capture {
    private static let context = CIContext(options: [.cacheIntermediates: false])

    /// Copies what we need from the frame. The JPEG is portrait (oriented .right), max 640 px.
    static func take(_ frame: ARFrame) -> Snapshot? {
        let buf = frame.capturedImage
        let w = CVPixelBufferGetWidth(buf), h = CVPixelBufferGetHeight(buf)
        guard w > 0, h > 0 else { return nil }
        let scale = 640.0 / CGFloat(max(w, h))
        let ci = CIImage(cvPixelBuffer: buf).oriented(.right)
            .transformed(by: CGAffineTransform(scaleX: scale, y: scale))
        let quality = CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String)
        guard let space = CGColorSpace(name: CGColorSpace.sRGB),
              let jpeg = context.jpegRepresentation(of: ci, colorSpace: space, options: [quality: 0.7]),
              let image = UIImage(data: jpeg) else { return nil }

        var depth: [Float]?
        var conf: [UInt8]?
        var dw = 0, dh = 0
        if let sd = frame.sceneDepth {
            let dm = sd.depthMap
            CVPixelBufferLockBaseAddress(dm, .readOnly)
            dw = CVPixelBufferGetWidth(dm)
            dh = CVPixelBufferGetHeight(dm)
            if CVPixelBufferGetPixelFormatType(dm) == kCVPixelFormatType_DepthFloat32,
               let base = CVPixelBufferGetBaseAddress(dm) {
                let bpr = CVPixelBufferGetBytesPerRow(dm)
                var out = [Float](repeating: 0, count: dw * dh)
                for y in 0..<dh {
                    let row = base.advanced(by: y * bpr).assumingMemoryBound(to: Float32.self)
                    for x in 0..<dw { out[y * dw + x] = row[x] }
                }
                depth = out
            }
            CVPixelBufferUnlockBaseAddress(dm, .readOnly)

            if let cm = sd.confidenceMap {
                CVPixelBufferLockBaseAddress(cm, .readOnly)
                if CVPixelBufferGetWidth(cm) == dw, CVPixelBufferGetHeight(cm) == dh,
                   let base = CVPixelBufferGetBaseAddress(cm) {
                    let bpr = CVPixelBufferGetBytesPerRow(cm)
                    var out = [UInt8](repeating: 0, count: dw * dh)
                    for y in 0..<dh {
                        let row = base.advanced(by: y * bpr).assumingMemoryBound(to: UInt8.self)
                        for x in 0..<dw { out[y * dw + x] = row[x] }
                    }
                    conf = out
                }
                CVPixelBufferUnlockBaseAddress(cm, .readOnly)
            }
        }

        // Floor = the lowest horizontal plane, preferring planes ARKit classified as floor.
        let planes = frame.anchors.compactMap { $0 as? ARPlaneAnchor }.filter { $0.alignment == .horizontal }
        let floors = planes.filter { p in
            if case .floor = p.classification { return true }
            return false
        }
        let floorY = (floors.isEmpty ? planes : floors).map { $0.transform.columns.3.y }.min()

        return Snapshot(
            jpeg: jpeg, image: image,
            imageSize: SIMD2(Float(w), Float(h)),
            intrinsics: frame.camera.intrinsics,
            cameraTransform: frame.camera.transform,
            depth: depth, confidence: conf, depthW: dw, depthH: dh,
            floorY: floorY
        )
    }
}

struct SizeMeasurement {
    let w: Float // cm
    let d: Float
    let h: Float
    let label: String
    let lidar: Bool
    let depthEstimated: Bool
    let center: SIMD3<Float>?      // world position on the floor, middle of the footprint
    let widthAxis: SIMD2<Float>?   // world xz direction of the width
}

enum MeasureError: Error { case noFloor, tooFewPoints }

/// Turns a detection box into real dimensions using the camera calibration
/// (intrinsics + pose) and, on LiDAR iPhones, the depth map.
enum Measurer {
    /// Box in normalized portrait coordinates (0...1, y down), as the JPEG was sent.
    struct Box { let x1, y1, x2, y2: Float }

    static func box(_ d: Detection, imageWidth: Double, imageHeight: Double) -> Box {
        let iw = Float(imageWidth), ih = Float(imageHeight)
        let x = Float(d.x), y = Float(d.y), w = Float(d.width), h = Float(d.height)
        return Box(
            x1: max(0, (x - w / 2) / iw), y1: max(0, (y - h / 2) / ih),
            x2: min(1, (x + w / 2) / iw), y2: min(1, (y + h / 2) / ih)
        )
    }

    static func measure(_ s: Snapshot, box b: Box, label: String) -> Result<SizeMeasurement, MeasureError> {
        if s.depth != nil, let m = withDepth(s, b, label) { return .success(m) }
        return withFloorPlane(s, b, label)
    }

    // The portrait JPEG is the sensor image turned 90 degrees clockwise, so a
    // normalized portrait point (x, y) is the sensor point (u, v) = (y, 1 - x).
    private static func sensor(_ x: Float, _ y: Float) -> SIMD2<Float> { SIMD2(y, 1 - x) }

    private static func xyz(_ v: SIMD4<Float>) -> SIMD3<Float> { SIMD3(v.x, v.y, v.z) }

    /// World ray through a normalized sensor point.
    private static func ray(_ s: Snapshot, _ n: SIMD2<Float>) -> (SIMD3<Float>, SIMD3<Float>) {
        let K = s.intrinsics
        let u = n.x * s.imageSize.x, v = n.y * s.imageSize.y
        // ARKit camera space: x right, y up, z toward the viewer; image v grows downward.
        let dx: Float = (u - K.columns.2.x) / K.columns.0.x
        let dy: Float = -(v - K.columns.2.y) / K.columns.1.y
        let dirCam = SIMD3<Float>(dx, dy, -1)
        let dir = simd_normalize(xyz(s.cameraTransform * SIMD4(dirCam, 0)))
        return (xyz(s.cameraTransform.columns.3), dir)
    }

    private static func percentile(_ sorted: [Float], _ p: Float) -> Float {
        guard !sorted.isEmpty else { return 0 }
        let i = Int((Float(sorted.count - 1) * p).rounded())
        return sorted[max(0, min(sorted.count - 1, i))]
    }

    /// Typical depth / width ratio, used only when the depth cannot be seen.
    private static func typicalDepthRatio(_ label: String) -> Float {
        switch label {
        case "couch": return 0.42
        case "chair": return 1.0
        case "bed": return 1.4
        case "dining table": return 0.56
        case "tv", "laptop", "clock", "book": return 0.06
        case "refrigerator", "oven", "microwave": return 1.05
        case "potted plant", "vase", "suitcase": return 0.6
        case "bench": return 0.3
        default: return 0.6
        }
    }

    // MARK: LiDAR: unproject the depth samples inside the box

    private static func withDepth(_ s: Snapshot, _ b: Box, _ label: String) -> SizeMeasurement? {
        guard let depth = s.depth, s.depthW > 0, s.depthH > 0 else { return nil }
        let dw = s.depthW, dh = s.depthH
        let sx = Float(dw) / s.imageSize.x, sy = Float(dh) / s.imageSize.y
        let K = s.intrinsics
        let fx = K.columns.0.x * sx, fy = K.columns.1.y * sy
        let cx = K.columns.2.x * sx, cy = K.columns.2.y * sy

        // Shrink the box only a hair: shrinking more cuts real width off the object.
        // Background at the edges is dropped by the distance filter below.
        let mx = (b.x2 - b.x1) * 0.01, my = (b.y2 - b.y1) * 0.01
        let a = sensor(b.x1 + mx, b.y1 + my), c = sensor(b.x2 - mx, b.y2 - my)
        let u0 = max(0, Int(min(a.x, c.x) * Float(dw))), u1 = min(dw - 1, Int(max(a.x, c.x) * Float(dw)))
        let v0 = max(0, Int(min(a.y, c.y) * Float(dh))), v1 = min(dh - 1, Int(max(a.y, c.y) * Float(dh)))
        guard u1 > u0, v1 > v0 else { return nil }

        var pts: [SIMD3<Float>] = []
        var dists: [Float] = []
        pts.reserveCapacity((u1 - u0 + 2) * (v1 - v0 + 2) / 4)
        // every second depth pixel is plenty and keeps the footprint search below fast
        for v in stride(from: v0, through: v1, by: 2) {
            for u in stride(from: u0, through: u1, by: 2) {
                let i = v * dw + u
                if let conf = s.confidence, conf[i] < 1 { continue } // drop low confidence
                let d = depth[i]
                guard d.isFinite, d > 0.1, d < 8 else { continue }
                let px: Float = (Float(u) + 0.5 - cx) / fx * d
                let py: Float = -(Float(v) + 0.5 - cy) / fy * d
                let pc = SIMD4<Float>(px, py, -d, 1)
                pts.append(xyz(s.cameraTransform * pc))
                dists.append(d)
            }
        }
        guard pts.count >= 50 else { return nil }

        // Floor first, then the room behind: a percentile cut on distance would also cut the
        // far ends of wide furniture (checked in tools/test-measure.mjs of the web app).
        let ysAll = pts.map { $0.y }.sorted()
        let floor = s.floorY ?? percentile(ysAll, 0.02)
        var above: [SIMD3<Float>] = []
        var aboveD: [Float] = []
        for (p, d) in zip(pts, dists) where p.y > floor + 0.02 { above.append(p); aboveD.append(d) }
        guard above.count >= 30 else { return nil }
        let med = percentile(aboveD.sorted(), 0.5)
        var kept: [SIMD3<Float>] = []
        kept.reserveCapacity(above.count)
        for (p, d) in zip(above, aboveD) where d <= med + 1 && d >= med - 2 { kept.append(p) }
        guard kept.count >= 30 else { return nil }

        let ys = kept.map { $0.y }.sorted()
        let height = percentile(ys, 0.98) - floor

        // Footprint: the smallest rectangle around the points seen from above, turned in
        // 2 degree steps. Furniture is rectangular; with two sides in view the principal
        // axis would run diagonally and make the footprint too big.
        func extent(_ a: SIMD2<Float>) -> (lo: Float, hi: Float) {
            let v = kept.map { simd_dot(SIMD2<Float>($0.x, $0.z), a) }.sorted()
            return (percentile(v, 0.02), percentile(v, 0.98))
        }
        var bestArea = Float.greatestFiniteMagnitude
        var ax1 = SIMD2<Float>(1, 0), ax2 = SIMD2<Float>(0, 1)
        var r1: (lo: Float, hi: Float) = (0, 0), r2: (lo: Float, hi: Float) = (0, 0)
        for deg in stride(from: 0, to: 90, by: 2) {
            let r = Float(deg) * .pi / 180
            let a = SIMD2<Float>(cos(r), sin(r)), c = SIMD2<Float>(-sin(r), cos(r))
            let ea = extent(a), ec = extent(c)
            let area = (ea.hi - ea.lo) * (ec.hi - ec.lo)
            if area < bestArea { bestArea = area; ax1 = a; ax2 = c; r1 = ea; r2 = ec }
        }
        let e1 = r1.hi - r1.lo
        let e2 = r2.hi - r2.lo
        let off1: SIMD2<Float> = ax1 * ((r1.hi + r1.lo) / 2)
        let off2: SIMD2<Float> = ax2 * ((r2.hi + r2.lo) / 2)
        let mid: SIMD2<Float> = off1 + off2

        // Width is the axis that runs across the view, depth the one going away from the camera.
        let fwd3 = -xyz(s.cameraTransform.columns.2)
        var fwd = SIMD2<Float>(fwd3.x, fwd3.z)
        if simd_length(fwd) > 1e-4 { fwd = simd_normalize(fwd) }
        let firstIsWidth = abs(simd_dot(ax1, fwd)) <= abs(simd_dot(ax2, fwd))
        let width = firstIsWidth ? e1 : e2
        var deep = firstIsWidth ? e2 : e1
        let widthAxis = firstIsWidth ? ax1 : ax2

        // The back is hidden. The depth is only seen when the camera looks down on the top
        // or at a second side; when the measured depth is far too small for this kind of
        // object, only the front was seen.
        let camY = s.cameraTransform.columns.3.y
        let ratio = typicalDepthRatio(label)
        var estimated = false
        if camY < floor + height + 0.05 || deep < ratio * width * 0.5 {
            estimated = true
            deep = max(deep, ratio * width)
        }

        return SizeMeasurement(
            w: width * 100, d: deep * 100, h: height * 100, label: label,
            lidar: true, depthEstimated: estimated,
            center: SIMD3(mid.x, floor, mid.y), widthAxis: widthAxis
        )
    }

    // MARK: Without depth: rays through the box corners onto the floor plane

    private static func floorHit(_ s: Snapshot, _ n: SIMD2<Float>, floor: Float) -> SIMD3<Float>? {
        let (o, d) = ray(s, n)
        guard abs(d.y) > 1e-4 else { return nil }
        let t = (floor - o.y) / d.y
        return t > 0 ? o + d * t : nil
    }

    private static func withFloorPlane(_ s: Snapshot, _ b: Box, _ label: String) -> Result<SizeMeasurement, MeasureError> {
        guard let floor = s.floorY else { return .failure(.noFloor) }
        let midX = (b.x1 + b.x2) / 2
        guard let pl = floorHit(s, sensor(b.x1, b.y2), floor: floor),
              let pr = floorHit(s, sensor(b.x2, b.y2), floor: floor),
              let pb = floorHit(s, sensor(midX, b.y2), floor: floor) else { return .failure(.tooFewPoints) }
        let width = simd_distance(pl, pr)

        // Height: closest point on a vertical line through a floor point to the top ray.
        let (o, d) = ray(s, sensor(midX, b.y1))
        let up = SIMD3<Float>(0, 1, 0)
        func heightAt(_ q: SIMD3<Float>) -> Float? {
            let w0 = q - o
            let bb = simd_dot(up, d), cc = simd_dot(d, d)
            let dd = simd_dot(up, w0), ee = simd_dot(d, w0)
            let denom = cc - bb * bb
            guard abs(denom) > 1e-6 else { return nil }
            return (bb * ee - cc * dd) / denom
        }
        let deep = typicalDepthRatio(label) * width
        let camPos = xyz(s.cameraTransform.columns.3)
        var away = SIMD2<Float>(pb.x - camPos.x, pb.z - camPos.z)
        if simd_length(away) > 1e-4 { away = simd_normalize(away) }
        guard var height = heightAt(pb) else { return .failure(.tooFewPoints) }
        // Below eye level the top surface is visible, so the top of the box is the BACK top
        // edge: measure on a vertical line moved back by the typical depth.
        if floor + height < camPos.y {
            let back = SIMD3<Float>(pb.x + away.x * deep, floor, pb.z + away.y * deep)
            if let hb = heightAt(back) { height = hb }
        }
        guard width > 0.02, height > 0.02 else { return .failure(.tooFewPoints) }
        let center = SIMD3<Float>(pb.x + away.x * deep / 2, floor, pb.z + away.y * deep / 2)
        var axis = SIMD2<Float>(pr.x - pl.x, pr.z - pl.z)
        if simd_length(axis) > 1e-4 { axis = simd_normalize(axis) }

        return .success(SizeMeasurement(
            w: width * 100, d: deep * 100, h: height * 100, label: label,
            lidar: false, depthEstimated: true, center: center, widthAxis: axis
        ))
    }
}
