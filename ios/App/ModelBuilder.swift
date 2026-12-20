import RealityKit
import UIKit
import simd

/// Builds a model from parts at its real size. Meters, Y up, front is +Z.
enum ModelBuilder {
    /// Returns the root entity (with a collision box for the gestures) and its size in meters.
    @MainActor
    static func build(_ spec: ModelSpec) -> (ModelEntity, SIMD3<Float>) {
        let root = ModelEntity()
        var lo = SIMD3<Float>(repeating: .greatestFiniteMagnitude)
        var hi = SIMD3<Float>(repeating: -.greatestFiniteMagnitude)
        for p in spec.parts where p.size.count == 3 && p.pos.count == 3 {
            let s = SIMD3<Float>(p.size[0], p.size[1], p.size[2]) / 100
            let c = SIMD3<Float>(p.pos[0], p.pos[1], p.pos[2]) / 100
            lo = simd_min(lo, SIMD3(c.x - s.x / 2, c.y, c.z - s.z / 2))
            hi = simd_max(hi, SIMD3(c.x + s.x / 2, c.y + s.y, c.z + s.z / 2))
        }
        guard lo.x <= hi.x else { return (root, .zero) }

        // On a wall the back of the model touches the wall, so z starts at 0 there.
        let shiftZ: Float = spec.wall ? -lo.z : 0
        var cache: [String: PhysicallyBasedMaterial] = [:]

        for p in spec.parts where p.size.count == 3 && p.pos.count == 3 {
            let s = SIMD3<Float>(p.size[0], p.size[1], p.size[2]) / 100
            let c = SIMD3<Float>(p.pos[0], p.pos[1], p.pos[2]) / 100
            let mat: PhysicallyBasedMaterial
            if let m = cache[p.mat] {
                mat = m
            } else {
                mat = material(spec.materials[p.mat])
                cache[p.mat] = mat
            }
            let part: ModelEntity
            if p.shape == "cyl", let cyl = unitCylinder() {
                // Unit cylinder scaled per axis gives the elliptic cylinders the web app uses.
                part = ModelEntity(mesh: cyl, materials: [mat])
                part.scale = s
            } else {
                part = ModelEntity(mesh: .generateBox(size: s), materials: [mat])
            }
            part.position = SIMD3(c.x, c.y + s.y / 2, c.z + shiftZ)
            root.addChild(part)
        }

        let size = hi - lo
        let center = SIMD3<Float>((lo.x + hi.x) / 2, size.y / 2, (lo.z + hi.z) / 2 + shiftZ)
        root.collision = CollisionComponent(shapes: [ShapeResource.generateBox(size: size).offsetBy(translation: center)])
        return (root, size)
    }

    /// Cylinder meshes exist from iOS 18 on; older systems get a box of the same size.
    @MainActor
    private static func unitCylinder() -> MeshResource? {
        if #available(iOS 18.0, *) {
            return MeshResource.generateCylinder(height: 1, radius: 0.5)
        }
        return nil
    }

    private static func material(_ def: MaterialDef?) -> PhysicallyBasedMaterial {
        var m = PhysicallyBasedMaterial()
        m.baseColor = PhysicallyBasedMaterial.BaseColor(tint: UIColor(hex: def?.color ?? "#c49a6c"))
        m.roughness = PhysicallyBasedMaterial.Roughness(floatLiteral: def?.rough ?? 0.8)
        m.metallic = PhysicallyBasedMaterial.Metallic(floatLiteral: def?.metal ?? 0)
        return m
    }
}
