import ARKit
import RealityKit
import UIKit
import simd

/// The one ARView of the app. Placing and measuring share it, so the camera,
/// tracking and renderer exist once and the session pauses when no AR screen is open.
@MainActor
final class ARHost: NSObject {
    static let shared = ARHost()

    let arView: ARView
    let hasLiDAR = ARWorldTrackingConfiguration.supportsFrameSemantics(.sceneDepth)

    /// Called after a model was put into the room.
    var onPlaced: (() -> Void)?

    private let coach = ARCoachingOverlayView()
    private var anchor: AnchorEntity?
    private var gestures: [UIGestureRecognizer] = []
    private var pending: ModelSpec? // set while waiting for a tap to place

    private override init() {
        arView = ARView(frame: .zero, cameraMode: .ar, automaticallyConfigureSession: false)
        super.init()
        // Effects nobody needs for furniture cost GPU time and battery.
        arView.renderOptions.insert(.disableMotionBlur)
        arView.renderOptions.insert(.disableDepthOfField)
        arView.renderOptions.insert(.disableCameraGrain)

        coach.session = arView.session
        coach.activatesAutomatically = true
        coach.goal = .horizontalPlane
        coach.translatesAutoresizingMaskIntoConstraints = false
        arView.addSubview(coach)
        NSLayoutConstraint.activate([
            coach.topAnchor.constraint(equalTo: arView.topAnchor),
            coach.bottomAnchor.constraint(equalTo: arView.bottomAnchor),
            coach.leadingAnchor.constraint(equalTo: arView.leadingAnchor),
            coach.trailingAnchor.constraint(equalTo: arView.trailingAnchor),
        ])
        arView.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tapped(_:))))
    }

    // MARK: Modes

    /// Wait for a tap, then put the model there. reset = start tracking from scratch.
    func startPlacing(_ spec: ModelSpec, reset: Bool) {
        let config = ARWorldTrackingConfiguration()
        config.planeDetection = spec.wall ? [.vertical, .horizontal] : [.horizontal]
        config.environmentTexturing = .automatic
        arView.session.run(config, options: reset ? [.resetTracking, .removeExistingAnchors] : [])
        coach.goal = spec.wall ? .verticalPlane : .horizontalPlane
        clearModel()
        pending = spec
    }

    /// Camera + LiDAR depth (where the iPhone has it) for measuring.
    func startMeasuring(reset: Bool) {
        let config = ARWorldTrackingConfiguration()
        config.planeDetection = [.horizontal]
        if hasLiDAR { config.frameSemantics.insert(.sceneDepth) }
        arView.session.run(config, options: reset ? [.resetTracking, .removeExistingAnchors] : [])
        coach.goal = .horizontalPlane
        clearModel()
        pending = nil
    }

    func stop() {
        pending = nil
        clearModel()
        arView.session.pause()
    }

    // MARK: Placing

    /// Puts the model at a world position, its width along the given floor direction.
    func place(_ spec: ModelSpec, at position: SIMD3<Float>, widthAxis: SIMD2<Float>?) {
        var yaw = facingCameraYaw(from: position)
        if let a = widthAxis, simd_length(a) > 1e-4 {
            // Model +X along the width axis; flip if its front (+Z) would face away from the camera.
            yaw = atan2(-a.y, a.x)
            let front = SIMD2<Float>(sin(yaw), cos(yaw))
            let cam = arView.cameraTransform.translation
            let toCam = SIMD2<Float>(cam.x - position.x, cam.z - position.z)
            if simd_dot(front, toCam) < 0 { yaw += .pi }
        }
        var m = simd_float4x4(simd_quatf(angle: yaw, axis: SIMD3<Float>(0, 1, 0)))
        m.columns.3 = SIMD4<Float>(position.x, position.y, position.z, 1)
        pending = spec
        attach(spec, transform: m)
    }

    @objc private func tapped(_ g: UITapGestureRecognizer) {
        guard let spec = pending else { return }
        let point = g.location(in: arView)
        let alignment: ARRaycastQuery.TargetAlignment = spec.wall ? .vertical : .horizontal
        guard let hit = arView.raycast(from: point, allowing: .estimatedPlane, alignment: alignment).first else { return }
        let t = hit.worldTransform
        let pos = SIMD3<Float>(t.columns.3.x, t.columns.3.y, t.columns.3.z)
        var m: simd_float4x4
        if spec.wall {
            m = wallTransform(hit: t, position: pos)
        } else {
            m = simd_float4x4(simd_quatf(angle: facingCameraYaw(from: pos), axis: SIMD3<Float>(0, 1, 0)))
        }
        m.columns.3 = SIMD4<Float>(pos.x, pos.y, pos.z, 1)
        attach(spec, transform: m)
    }

    private func attach(_ spec: ModelSpec, transform: simd_float4x4) {
        clearModel()
        let (model, _) = ModelBuilder.build(spec)
        let a = AnchorEntity(world: transform)
        a.addChild(model)
        arView.scene.addAnchor(a)
        anchor = a
        // Real size is the point of the app: move and turn, never scale.
        gestures = arView.installGestures([.translation, .rotation], for: model).compactMap { $0 as? UIGestureRecognizer }
        onPlaced?()
    }

    private func clearModel() {
        for g in gestures { arView.removeGestureRecognizer(g) }
        gestures = []
        if let a = anchor { arView.scene.removeAnchor(a) }
        anchor = nil
    }

    /// Rotation about Y so the model's front (+Z) looks at the camera.
    private func facingCameraYaw(from p: SIMD3<Float>) -> Float {
        let cam = arView.cameraTransform.translation
        return atan2(cam.x - p.x, cam.z - p.z)
    }

    /// Model +Z along the wall normal (toward the room), +Y up.
    private func wallTransform(hit t: simd_float4x4, position: SIMD3<Float>) -> simd_float4x4 {
        let cam = arView.cameraTransform.translation
        let toCam = SIMD3<Float>(cam.x - position.x, 0, cam.z - position.z)
        var n = SIMD3<Float>(t.columns.1.x, 0, t.columns.1.z)
        if simd_length(n) < 0.3 { n = SIMD3<Float>(t.columns.2.x, 0, t.columns.2.z) }
        if simd_length(n) < 1e-3 { n = toCam }
        if simd_length(n) < 1e-3 { n = SIMD3<Float>(0, 0, 1) }
        n = simd_normalize(n)
        if simd_dot(n, toCam) < 0 { n = -n }
        let up = SIMD3<Float>(0, 1, 0)
        let x = simd_normalize(simd_cross(up, n))
        return simd_float4x4(simd_quatf(simd_float3x3(columns: (x, up, n))))
    }
}
