import Foundation

/// One detection, in pixels of the image that was sent (portrait JPEG).
struct Detection: Decodable {
    let x: Double
    let y: Double
    let width: Double
    let height: Double
    let label: String
    let confidence: Double

    enum CodingKeys: String, CodingKey {
        case x, y, width, height, confidence
        case label = "class"
    }
}

struct DetectionResult {
    let detections: [Detection] // most confident first
    let imageWidth: Double
    let imageHeight: Double
}

/// Sends one frame to the Roboflow workflow "oku-furniture" through the senseiissei.dev proxy.
/// The proxy adds the Roboflow key, so no secret ships with the app.
enum Detector {
    private static let url = URL(string: "https://senseiissei.dev/oku/api/detect")!

    private static let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 20
        c.urlCache = nil
        return URLSession(configuration: c)
    }()

    private struct Response: Decodable {
        struct Output: Decodable { let predictions: Block }
        struct Block: Decodable { let image: Size; let predictions: [Detection] }
        struct Size: Decodable { let width: Double; let height: Double }
        let outputs: [Output]
    }

    static func detect(jpeg: Data) async throws -> DetectionResult {
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let body: [String: Any] = ["inputs": ["image": ["type": "base64", "value": jpeg.base64EncodedString()]]]
        req.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, resp) = try await session.data(for: req)
        guard let http = resp as? HTTPURLResponse, http.statusCode == 200 else {
            throw URLError(.badServerResponse)
        }
        let r = try JSONDecoder().decode(Response.self, from: data)
        guard let block = r.outputs.first?.predictions else {
            throw URLError(.cannotParseResponse)
        }
        return DetectionResult(
            detections: block.predictions.sorted { $0.confidence > $1.confidence },
            imageWidth: block.image.width,
            imageHeight: block.image.height
        )
    }
}
