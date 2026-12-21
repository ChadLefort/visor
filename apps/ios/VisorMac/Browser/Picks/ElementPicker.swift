import AppKit
import VisorKit

enum ElementPicker {
  private static let margin = 24.0

  private static let highlightConfig: [String: Any] = [
    "showInfo": true,
    "showStyles": true,
    "contentColor": ["r": 111, "g": 168, "b": 220, "a": 0.66],
    "paddingColor": ["r": 147, "g": 196, "b": 125, "a": 0.55],
    "borderColor": ["r": 255, "g": 229, "b": 153, "a": 0.66],
    "marginColor": ["r": 246, "g": 178, "b": 107, "a": 0.66],
  ]

  static func choose(in tab: BrowserTab) async throws -> Int? {
    let target = try await tab.cdpTarget()
    let cdp = try CDPClient.connect(to: target)
    defer { cdp.close() }

    try await cdp.send("DOM.enable")
    try await cdp.send("Overlay.enable")
    try await cdp.send(
      "Overlay.setInspectMode", params: ["mode": "searchForNode", "highlightConfig": highlightConfig])

    let event = try await cdp.nextEvent("Overlay.inspectNodeRequested")
    _ = try? await cdp.send("Overlay.setInspectMode", params: ["mode": "none", "highlightConfig": [:]])

    return event["backendNodeId"] as? Int
  }

  static func cancel(in tab: BrowserTab) {
    Task {
      guard let target = try? await tab.cdpTarget(), let cdp = try? CDPClient.connect(to: target) else { return }
      defer { cdp.close() }

      _ = try? await cdp.send("Overlay.setInspectMode", params: ["mode": "none", "highlightConfig": [:]])
    }
  }

  #if DEBUG
    static func point(at selector: String, take: Bool, in tab: BrowserTab) async -> Bool {
      guard let target = try? await tab.cdpTarget(), let cdp = try? CDPClient.connect(to: target) else { return false }
      defer { cdp.close() }

      let escaped = selector.replacing("\\", with: "\\\\").replacing("'", with: "\\'")
      let expr = "Boolean(document.querySelector('\(escaped)'))"
      let reply = try? await cdp.send("Runtime.evaluate", params: ["expression": expr, "returnByValue": true])
      let found = (reply?["result"] as? [String: Any])?["value"] as? Bool ?? false
      return found && !take
    }
  #endif

  static func capture(_ tab: BrowserTab, backendNodeID: Int?) async throws -> BrowserPick {
    let target = try await tab.cdpTarget()
    let cdp = try CDPClient.connect(to: target)
    defer { cdp.close() }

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
    let screenshot = try await cdp.send(
      "Page.captureScreenshot",
      params: [
        "format": "png",
        "clip": [
          "x": clip.minX,
          "y": clip.minY,
          "width": clip.width,
          "height": clip.height,
          "scale": 1,
        ],
      ])
    guard let image = screenshot["data"] as? String else { throw PickFailure.noScreenshot }

    var pick: [String: Any] = [
      "kind": rect == nil ? "view" : "element",
      "url": measured["url"] as? String ?? tab.address?.absoluteString ?? "",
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
