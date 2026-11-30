// Find the face of each hero cutout with Apple Vision (runs locally).
// Output: JSON lines {file, w, h, method, x, y, size} — x/y = face centre, size = face width, all normalized to the image (y down).
import Foundation
import Vision
import CoreGraphics
import ImageIO

func loadFlattened(_ url: URL) -> CGImage? {
    guard let src = CGImageSourceCreateWithURL(url as CFURL, nil),
          let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else { return nil }
    let w = img.width, h = img.height
    guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
                              space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
    ctx.setFillColor(CGColor(red: 0.55, green: 0.55, blue: 0.58, alpha: 1)) // mid grey: transparent areas don't read as black hair/mask
    ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
    ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
    return ctx.makeImage()
}

let dir = URL(fileURLWithPath: CommandLine.arguments[1])
let files = try FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)
    .filter { $0.pathExtension == "webp" || $0.pathExtension == "png" }
    .sorted { $0.lastPathComponent < $1.lastPathComponent }

for url in files {
    guard let img = loadFlattened(url) else { continue }
    let W = Double(img.width), H = Double(img.height)
    let handler = VNImageRequestHandler(cgImage: img, options: [:])
    var out: [String: Any] = ["file": url.lastPathComponent, "w": Int(W), "h": Int(H)]

    // 1) face rectangles: take the largest, highest-confidence face
    let faceReq = VNDetectFaceRectanglesRequest()
    try? handler.perform([faceReq])
    if let face = (faceReq.results ?? []).filter({ $0.confidence > 0.5 }).max(by: { $0.boundingBox.width < $1.boundingBox.width }) {
        let b = face.boundingBox // normalized, origin bottom-left
        out["method"] = "face"
        out["x"] = Double(b.midX); out["y"] = 1 - Double(b.midY); out["size"] = Double(b.width)
        out["conf"] = Double(face.confidence)
    } else {
        // 2) body pose: head joints (nose, eyes, ears)
        let poseReq = VNDetectHumanBodyPoseRequest()
        try? handler.perform([poseReq])
        if let pose = poseReq.results?.first,
           let pts = try? pose.recognizedPoints(.face) {
            let good = pts.values.filter { $0.confidence > 0.25 }
            if good.count >= 2 {
                let xs = good.map { Double($0.location.x) }, ys = good.map { 1 - Double($0.location.y) }
                let cx = xs.reduce(0, +) / Double(xs.count), cy = ys.reduce(0, +) / Double(ys.count)
                let span = max((xs.max()! - xs.min()!), (ys.max()! - ys.min()!) * H / W)
                out["method"] = "pose"
                out["x"] = cx; out["y"] = cy; out["size"] = max(span * 1.6, 0.08)
            }
        }
    }
    if out["method"] == nil { out["method"] = "none" }
    if let data = try? JSONSerialization.data(withJSONObject: out), let s = String(data: data, encoding: .utf8) { print(s) }
}
