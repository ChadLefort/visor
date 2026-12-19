import AppKit
import VisorKit
import WebKit

enum ElementPicker {
  private static let margin = 24.0

  struct Chosen {
    let point: CGPoint
    let token: String
  }

  static func choose(in web: WKWebView) async throws -> Chosen? {
    let chosen =
      try await web.callAsyncJavaScript(PickerScript.overlay, contentWorld: BrowserWorld.picker) as? [String: Any]

    guard let x = number(chosen?["x"]), let y = number(chosen?["y"]), let token = chosen?["token"] as? String else {
      return nil
    }

    return Chosen(point: CGPoint(x: x, y: y), token: token)
  }

  static func cancel(in web: WKWebView) {
    web.evaluateJavaScript("window.__visorPick && window.__visorPick.cancel()", in: nil, in: BrowserWorld.picker) {
      _ in
    }
  }

  #if DEBUG
    static func point(at selector: String, take: Bool, in web: WKWebView) async -> Bool {
      let pointed = try? await web.callAsyncJavaScript(
        "return window.__visorPick ? window.__visorPick.at(selector, take) : false",
        arguments: ["selector": selector, "take": take], contentWorld: BrowserWorld.picker)

      return pointed as? Bool ?? false
    }
  #endif

  // oxlint-disable-next-line visor/comments -- frameworks attach component data in the page's own WebKit script world
  /// Measured where the page's own scripts run, since frameworks leave their components on elements there.
  static func capture(_ web: WKWebView, _ chosen: Chosen?) async throws -> BrowserPick {
    let measured =
      try await web.callAsyncJavaScript(
        PickerScript.find + "return (\(PickerScript.measure)).call(element, maxHtml);",
        arguments: [
          "token": chosen?.token ?? "", "x": chosen?.point.x ?? 0, "y": chosen?.point.y ?? 0,
          "maxHtml": BrowserPick.maxHtml,
        ],
        contentWorld: .page) as? [String: Any]

    guard let measured, let viewport = box(measured["viewport"]) else { throw PickFailure.unmeasured }

    let rect = box(measured["rect"])
    let clip = clip(rect, in: viewport)
    let image = try await snapshot(web, clip.offsetBy(dx: -viewport.minX, dy: -viewport.minY))
    var pick: [String: Any] = [
      "kind": rect == nil ? "view" : "element",
      "url": measured["url"] as? String ?? web.url?.absoluteString ?? "",
      "title": measured["title"] as? String ?? "",
      "image": image,
      "size": ["width": clip.width, "height": clip.height],
    ]

    if let rect {
      pick["box"] = [
        "x": rect.minX - clip.minX, "y": rect.minY - clip.minY, "width": rect.width, "height": rect.height,
      ]
    }

    if let element = measured["element"] { pick["element"] = element }

    return try JSONDecoder().decode(BrowserPick.self, from: JSONSerialization.data(withJSONObject: pick))
  }

  private static func clip(_ rect: CGRect?, in viewport: CGRect) -> CGRect {
    guard let rect else { return viewport }

    let left = max(rect.minX - margin, viewport.minX)
    let top = max(rect.minY - margin, viewport.minY)
    let right = min(rect.maxX + margin, viewport.maxX)
    let bottom = min(rect.maxY + margin, viewport.maxY)

    return CGRect(x: left, y: top, width: max(1, right - left), height: max(1, bottom - top))
  }

  private static func snapshot(_ web: WKWebView, _ part: CGRect) async throws -> String {
    let zoom = web.pageZoom
    let configuration = WKSnapshotConfiguration()

    configuration.rect = CGRect(
      x: part.minX * zoom, y: part.minY * zoom, width: part.width * zoom, height: part.height * zoom)
    configuration.afterScreenUpdates = true

    let image = try await web.takeSnapshot(configuration: configuration)

    guard
      let picture = image.cgImage(forProposedRect: nil, context: nil, hints: nil),
      let png = NSBitmapImageRep(cgImage: picture).representation(using: .png, properties: [:])
    else { throw PickFailure.noScreenshot }

    return png.base64EncodedString()
  }

  private static func box(_ value: Any?) -> CGRect? {
    guard
      let value = value as? [String: Any], let x = number(value["x"]), let y = number(value["y"]),
      let width = number(value["width"]), let height = number(value["height"])
    else { return nil }

    return CGRect(x: x, y: y, width: width, height: height)
  }

  private static func number(_ value: Any?) -> Double? { (value as? NSNumber)?.doubleValue }

  enum PickFailure: LocalizedError {
    case unmeasured, noScreenshot

    var errorDescription: String? {
      switch self {
      case .unmeasured: "The page didn't say what was picked."
      case .noScreenshot: "The screenshot didn't come out."
      }
    }
  }
}
