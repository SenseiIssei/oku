import Foundation
import UIKit

/// One catalog entry, read from catalog.json (shared with the web app).
struct Product: Decodable, Identifiable {
    let id: String
    let cat: String
    let name: [String: String]
    let w: Float
    let d: Float
    let h: Float
    let placement: String
    let coco: [String]

    var title: String { name[L.de ? "de" : "en"] ?? name["de"] ?? id }
    var isWall: Bool { placement == "wall" }

    enum CodingKeys: String, CodingKey { case id, cat, name, w, d, h, placement, coco }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        cat = try c.decodeIfPresent(String.self, forKey: .cat) ?? ""
        name = try c.decode([String: String].self, forKey: .name)
        w = try c.decode(Float.self, forKey: .w)
        d = try c.decode(Float.self, forKey: .d)
        h = try c.decode(Float.self, forKey: .h)
        placement = try c.decodeIfPresent(String.self, forKey: .placement) ?? "floor"
        coco = try c.decodeIfPresent([String].self, forKey: .coco) ?? []
    }
}

struct MaterialDef: Decodable {
    let color: String
    let rough: Float?
    let metal: Float?
}

/// A box or upright cylinder. size = [w, h, d] in cm, pos = bottom center [x, y, z] in cm.
struct PartDef: Decodable {
    let shape: String
    let mat: String
    let size: [Float]
    let pos: [Float]
}

private struct PartsFile: Decodable {
    struct Entry: Decodable { let id: String; let parts: [PartDef] }
    let materials: [String: MaterialDef]
    let products: [Entry]
}

/// Everything needed to build a model at real size.
struct ModelSpec {
    let title: String
    let parts: [PartDef]
    let materials: [String: MaterialDef]
    let wall: Bool

    /// A single box or cylinder of the given size in cm.
    static func custom(title: String, w: Float, d: Float, h: Float, cylinder: Bool, colorHex: String, wall: Bool) -> ModelSpec {
        ModelSpec(
            title: title,
            parts: [PartDef(shape: cylinder ? "cyl" : "box", mat: "m", size: [w, h, d], pos: [0, 0, 0])],
            materials: ["m": MaterialDef(color: colorHex, rough: 0.75, metal: 0)],
            wall: wall
        )
    }
}

final class Catalog {
    static let shared = Catalog()

    let products: [Product]
    private let parts: [String: [PartDef]]
    private let materials: [String: MaterialDef]

    private init() {
        let dec = JSONDecoder()
        if let url = Bundle.main.url(forResource: "catalog", withExtension: "json"),
           let data = try? Data(contentsOf: url),
           let list = try? dec.decode([Product].self, from: data) {
            products = list
        } else {
            products = []
        }
        if let url = Bundle.main.url(forResource: "catalog-parts", withExtension: "json"),
           let data = try? Data(contentsOf: url),
           let file = try? dec.decode(PartsFile.self, from: data) {
            var map: [String: [PartDef]] = [:]
            for e in file.products { map[e.id] = e.parts }
            parts = map
            materials = file.materials
        } else {
            parts = [:]
            materials = [:]
        }
    }

    func spec(for p: Product) -> ModelSpec {
        if let ps = parts[p.id], !ps.isEmpty {
            return ModelSpec(title: p.title, parts: ps, materials: materials, wall: p.isWall)
        }
        // Without parts the product still shows at its real outer size.
        return .custom(title: p.title, w: p.w, d: p.d, h: p.h, cylinder: false, colorHex: "#c49a6c", wall: p.isWall)
    }

    /// First product whose coco list names the class (the build script puts the best match first).
    func match(label: String) -> Product? {
        products.first { $0.coco.first == label } ?? products.first { $0.coco.contains(label) }
    }
}

extension UIColor {
    convenience init(hex: String) {
        var s = hex.trimmingCharacters(in: .whitespaces)
        if s.hasPrefix("#") { s.removeFirst() }
        let v = UInt32(s, radix: 16) ?? 0xc49a6c
        self.init(
            red: CGFloat((v >> 16) & 0xff) / 255,
            green: CGFloat((v >> 8) & 0xff) / 255,
            blue: CGFloat(v & 0xff) / 255,
            alpha: 1
        )
    }

    var hexString: String {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        getRed(&r, green: &g, blue: &b, alpha: &a)
        let c = { (x: CGFloat) in max(0, min(255, Int((x * 255).rounded()))) }
        return String(format: "#%02x%02x%02x", c(r), c(g), c(b))
    }
}
