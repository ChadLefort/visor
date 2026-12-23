import AppKit
import VisorKit

enum ElementPicker {
  private static let margin = 24.0

  // oxlint-disable-next-line visor/comments -- Chromium's highlight has fills but no outline, and it names a node only once the document was asked for
  /// Waits for a click on an element and tells of each one the pointer comes over. An empty highlight keeps
  /// Chromium from drawing its own, since the pane draws the outline.
  static func choose(in tab: BrowserTab, over: @escaping (Int) -> Void) async throws -> Int? {
    let cdp = try tab.ensureDevTools()
    let listener = cdp.addListener(
      onEvent: { method, data in
        guard method == "Overlay.nodeHighlightRequested",
          let params = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          let node = params["nodeId"] as? Int
        else { return }

        over(node)
      }, onDetached: {})

    defer { cdp.removeListener(listener) }

    try await cdp.send("DOM.enable")
    try await cdp.send("DOM.getDocument", params: ["depth": 0])
    try await cdp.send("Overlay.enable")
    try await cdp.send("Overlay.setInspectMode", params: ["mode": "searchForNode", "highlightConfig": [:]])

    let event = try await cdp.nextEvent("Overlay.inspectNodeRequested")
    _ = try? await cdp.send("Overlay.setInspectMode", params: ["mode": "none", "highlightConfig": [:]])

    return event["backendNodeId"] as? Int
  }

  static func frame(of node: Int, in tab: BrowserTab) async throws -> CGRect? {
    let reply = try await tab.ensureDevTools().send("DOM.getBoxModel", params: ["nodeId": node])

    guard let edges = (reply["model"] as? [String: Any])?["border"] as? [Any] else { return nil }

    let at = edges.compactMap(number)
    let across = stride(from: 0, to: at.count, by: 2).map { at[$0] }
    let down = stride(from: 1, to: at.count, by: 2).map { at[$0] }

    guard let left = across.min(), let right = across.max(), let top = down.min(), let bottom = down.max() else {
      return nil
    }

    return CGRect(x: left, y: top, width: right - left, height: bottom - top)
  }

  static func cancel(in tab: BrowserTab) {
    Task {
      guard let cdp = try? tab.ensureDevTools() else { return }

      _ = try? await cdp.send("Overlay.setInspectMode", params: ["mode": "none", "highlightConfig": [:]])
    }
  }

  static func capture(_ tab: BrowserTab, backendNodeID: Int?) async throws -> BrowserPick {
    let cdp = try tab.ensureDevTools()

    let measured: [String: Any]?
    if let backendNodeID {
      let resolved = try await cdp.send("DOM.resolveNode", params: ["backendNodeId": backendNodeID])
      guard let objectID = (resolved["object"] as? [String: Any])?["objectId"] as? String else {
        throw PickFailure.unmeasured
      }

      let called = try await cdp.send(
        "Runtime.callFunctionOn",
        params: [
          "objectId": objectID,
          "functionDeclaration": BrowserPick.measure,
          "arguments": [["value": BrowserPick.maxHtml]],
          "returnByValue": true,
        ])
      measured = (called["result"] as? [String: Any])?["value"] as? [String: Any]
    } else {
      let expr = "(\(BrowserPick.measure)).call(null, \(BrowserPick.maxHtml))"
      let evaluated = try await cdp.send("Runtime.evaluate", params: ["expression": expr, "returnByValue": true])
      measured = (evaluated["result"] as? [String: Any])?["value"] as? [String: Any]
    }

    guard let measured, let viewport = box(measured["viewport"]) else { throw PickFailure.unmeasured }

    let rect = box(measured["rect"])
    let clip = clip(rect, in: viewport)
    let scale = try await cdp.send(
      "Runtime.evaluate", params: ["expression": "devicePixelRatio", "returnByValue": true])
    let screenshot = try await cdp.send("Page.captureScreenshot", params: ["format": "png"])
    guard
      let pixels = number((scale["result"] as? [String: Any])?["value"]),
      let view = (screenshot["data"] as? String).flatMap({ Data(base64Encoded: $0) }),
      let image = cut(clip.offsetBy(dx: -viewport.minX, dy: -viewport.minY), from: view, pixels: pixels)
    else { throw PickFailure.noScreenshot }

    var pick: [String: Any] = [
      "kind": rect == nil ? "view" : "element",
      "url": measured["url"] as? String ?? tab.address?.absoluteString ?? "",
      "title": measured["title"] as? String ?? "",
      "image": image.base64EncodedString(),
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

  // oxlint-disable-next-line visor/comments -- Chromium shrinks the page on screen to a screenshot's clip while it takes it
  private static func cut(_ piece: CGRect, from view: Data, pixels: Double) -> Data? {
    let piece = CGRect(
      x: (piece.minX * pixels).rounded(), y: (piece.minY * pixels).rounded(),
      width: (piece.width * pixels).rounded(), height: (piece.height * pixels).rounded())

    guard let picture = NSBitmapImageRep(data: view)?.cgImage?.cropping(to: piece) else { return nil }

    return NSBitmapImageRep(cgImage: picture).representation(using: .png, properties: [:])
  }

  private static func clip(_ rect: CGRect?, in viewport: CGRect) -> CGRect {
    guard let rect else { return viewport }

    let left = max(rect.minX - margin, viewport.minX)
    let top = max(rect.minY - margin, viewport.minY)
    let right = min(rect.maxX + margin, viewport.maxX)
    let bottom = min(rect.maxY + margin, viewport.maxY)

    return CGRect(x: left, y: top, width: max(1, right - left), height: max(1, bottom - top))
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
