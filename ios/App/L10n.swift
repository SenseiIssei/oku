import Foundation

/// Tiny string table, German first like the web app. No .strings files needed.
enum L {
    static let de: Bool = (Locale.preferredLanguages.first ?? "de").lowercased().hasPrefix("de")

    static func t(_ key: String) -> String {
        if de { return deMap[key] ?? key }
        return enMap[key] ?? deMap[key] ?? key
    }

    /// German or English name for a class of the Roboflow workflow (COCO names).
    static func label(_ cls: String) -> String {
        if !de { return cls }
        return labelsDE[cls] ?? cls
    }

    private static let number: NumberFormatter = {
        let f = NumberFormatter()
        f.locale = Locale(identifier: de ? "de_DE" : "en_US")
        f.maximumFractionDigits = 0
        return f
    }()

    static func cm(_ v: Float) -> String {
        number.string(from: NSNumber(value: v.rounded())) ?? "\(Int(v.rounded()))"
    }

    static func dims(w: Float, d: Float, h: Float) -> String {
        "\(cm(w)) × \(cm(d)) × \(cm(h)) cm"
    }

    private static let deMap: [String: String] = [
        "tagline": "Stell es in deinen Raum. In echter Größe.",
        "measure": "Messen & Erkennen",
        "measureFooter": "Richte die Kamera auf ein Möbelstück. Oku erkennt es und misst es mit der Kamera-Kalibrierung deines iPhones.",
        "lidarOn": "LiDAR erkannt: Breite, Tiefe und Höhe werden aus echten Tiefendaten gemessen.",
        "lidarOff": "Kein LiDAR: Oku misst über die Bodenebene, die Tiefe wird geschätzt.",
        "catalog": "Katalog",
        "custom": "Eigene Maße",
        "width": "Breite",
        "depth": "Tiefe",
        "height": "Höhe",
        "shape": "Form",
        "box": "Quader",
        "cylinder": "Zylinder",
        "place": "Platz",
        "floor": "Boden",
        "wall": "Wand",
        "color": "Farbe",
        "showAR": "In AR ansehen",
        "close": "Schließen",
        "tapFloor": "Tippe auf den Boden, um es hinzustellen.",
        "tapWall": "Tippe auf eine Wand, um es aufzuhängen.",
        "placed": "Ziehen zum Verschieben, mit zwei Fingern drehen. Die Größe bleibt echt. Tippen setzt es neu.",
        "measureHint": "Möbelstück ganz ins Bild nehmen, kurz ruhig halten, dann Messen tippen.",
        "measureBtn": "Messen",
        "busy": "Erkenne …",
        "nothing": "Nichts Bekanntes erkannt. Etwas näher ran oder anderer Winkel.",
        "netError": "Keine Verbindung zur Erkennung. Internet prüfen.",
        "noFrame": "Kamera noch nicht bereit.",
        "noFloor": "Boden noch nicht erkannt. Handy langsam über den Boden schwenken und neu messen.",
        "lidar": "gemessen mit LiDAR",
        "floorMethod": "gemessen über die Bodenebene",
        "depthEstimated": "Tiefe geschätzt",
        "product": "Passendes Produkt",
        "again": "Neu messen",
        "tapBox": "Tippe auf einen anderen Rahmen, um ihn zu messen.",
        "noProduct": "Kein passendes Produkt im Katalog.",
    ]

    private static let enMap: [String: String] = [
        "tagline": "Put it in your room. At real size.",
        "measure": "Measure & recognize",
        "measureFooter": "Point the camera at a piece of furniture. Oku recognizes it and measures it with your iPhone's camera calibration.",
        "lidarOn": "LiDAR found: width, depth and height come from real depth data.",
        "lidarOff": "No LiDAR: Oku measures against the floor plane, depth is estimated.",
        "catalog": "Catalog",
        "custom": "Your own size",
        "width": "Width",
        "depth": "Depth",
        "height": "Height",
        "shape": "Shape",
        "box": "Box",
        "cylinder": "Cylinder",
        "place": "Place",
        "floor": "Floor",
        "wall": "Wall",
        "color": "Color",
        "showAR": "View in AR",
        "close": "Close",
        "tapFloor": "Tap the floor to put it down.",
        "tapWall": "Tap a wall to hang it.",
        "placed": "Drag to move, twist with two fingers. The size stays real. Tap to put it somewhere else.",
        "measureHint": "Get the whole piece in view, hold still for a moment, then tap Measure.",
        "measureBtn": "Measure",
        "busy": "Recognizing …",
        "nothing": "Nothing known found. Get a bit closer or try another angle.",
        "netError": "Cannot reach the recognition service. Check the internet connection.",
        "noFrame": "Camera not ready yet.",
        "noFloor": "Floor not found yet. Sweep the phone slowly over the floor and measure again.",
        "lidar": "measured with LiDAR",
        "floorMethod": "measured against the floor plane",
        "depthEstimated": "depth estimated",
        "product": "Matching product",
        "again": "Measure again",
        "tapBox": "Tap another frame to measure it.",
        "noProduct": "No matching product in the catalog.",
    ]

    private static let labelsDE: [String: String] = [
        "couch": "Sofa", "chair": "Stuhl", "bed": "Bett", "dining table": "Tisch", "tv": "Fernseher",
        "refrigerator": "Kühlschrank", "potted plant": "Pflanze", "oven": "Ofen", "microwave": "Mikrowelle",
        "sink": "Spüle", "toilet": "Toilette", "bench": "Bank", "laptop": "Laptop", "book": "Buch",
        "clock": "Uhr", "vase": "Vase", "suitcase": "Koffer",
    ]
}
