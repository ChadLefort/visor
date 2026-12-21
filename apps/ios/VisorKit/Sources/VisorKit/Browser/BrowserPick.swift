import Foundation

public struct MessagePick: Sendable, Hashable {
  public enum Kind: String, Decodable, Sendable, Hashable {
    case element
    case view
  }

  public struct DetailRow: Sendable, Hashable {
    public let label: String
    public let value: String

    public var displayLabel: String { MessagePick.componentsFramework(label) == nil ? label : "Components" }

    public var isMonospaced: Bool { label == "Selector" || label == "Styles" }

    public var styleLines: [String]? { label == "Styles" ? value.components(separatedBy: "; ") : nil }
  }

  public struct Details: Sendable, Hashable {
    public let visibleRows: [DetailRow]
    public let framework: String?
    public let html: String?
  }

  public struct Attached: Sendable, Hashable {
    public let pick: MessagePick
    public let image: ImageAttachment?
  }

  public struct Split: Sendable, Hashable {
    public let text: String
    public let images: [ImageAttachment]
    public let picks: [Attached]
  }

  public let kind: Kind
  public let page: String
  public let title: String
  public let selector: String?
  public let source: String?
  public let details: String

  public var isElement: Bool { kind == .element && selector.map { !$0.isEmpty } == true }

  public var displayTitle: String {
    if isElement, let selector { return Self.selectorName(selector) }

    return title.isEmpty ? "Page" : title
  }

  public var fileName: String? {
    guard
      let source,
      let last = source.split(separator: "/", omittingEmptySubsequences: false).last,
      !last.isEmpty
    else { return nil }

    return String(last)
  }

  public var displayPage: String {
    guard
      let components = URLComponents(string: page, encodingInvalidCharacters: true),
      let scheme = components.scheme?.lowercased(),
      let rawHost = components.percentEncodedHost?.lowercased(),
      !rawHost.isEmpty
    else { return page }

    let host = rawHost.contains(":") && !rawHost.hasPrefix("[") ? "[\(rawHost)]" : rawHost
    let defaultPort: Int? =
      switch scheme {
      case "http", "ws": 80
      case "https", "wss": 443
      default: nil
      }
    let authority =
      if let port = components.port, port != defaultPort { "\(host):\(port)" } else { host }
    let path = components.percentEncodedPath

    return path == "/" ? authority : authority + path
  }

  public var parsedDetails: Details {
    let lines = details.components(separatedBy: "\n")
    let htmlIndex = lines.firstIndex(of: "HTML:")
    let head = htmlIndex.map { lines[..<$0] } ?? lines[...]
    var visibleRows: [DetailRow] = []
    var framework: String?

    for entry in head {
      guard let split = entry.range(of: ": ", options: .literal), split.lowerBound > entry.startIndex else {
        continue
      }

      let label = String(entry[..<split.lowerBound])
      let value = String(entry[split.upperBound...])

      if framework == nil, let found = Self.componentsFramework(label) { framework = found }

      if label != "Source" { visibleRows.append(DetailRow(label: label, value: value)) }
    }

    let html = htmlIndex.map { lines[lines.index(after: $0)...].joined(separator: "\n") }

    return Details(visibleRows: visibleRows, framework: framework, html: html)
  }

  public static func selectorName(_ selector: String) -> String {
    let last = selector.components(separatedBy: " > ").last ?? selector
    let suffix = /:nth-of-type\([0-9]+\)\z/.matchingSemantics(.unicodeScalar)

    return last.replacing(suffix, with: "")
  }

  public static func messagePicks(_ text: String) -> (text: String, picks: [MessagePick]) {
    let block =
      /<browser-pick kind="(element|view)" page="([^"]*)" title="([^"]*)">\n(.*?)\n<\/browser-pick>/
      .dotMatchesNewlines()
      .matchingSemantics(.unicodeScalar)
    var picks: [MessagePick] = []

    let rest = text.replacing(block) { match in
      let kind: Kind = match.output.1 == "view" ? .view : .element
      let details = String(match.output.4)

      picks.append(
        MessagePick(
          kind: kind,
          page: unattribute(String(match.output.2)),
          title: unattribute(String(match.output.3)),
          selector: line(details, label: "Selector"),
          source: line(details, label: "Source"),
          details: details
        ))

      return ""
    }

    return (rest.trimmingCharacters(in: .whitespacesAndNewlines), picks)
  }

  public static func split(text: String, images: [ImageAttachment]) -> Split {
    let parsed = messagePicks(text)

    guard !parsed.picks.isEmpty else { return Split(text: text, images: images, picks: []) }

    let own = images.count - parsed.picks.count
    let plain = own > 0 ? Array(images.prefix(own)) : []
    let attached = parsed.picks.enumerated().map { index, pick in
      let imageIndex = own + index
      let image = (0..<images.count).contains(imageIndex) ? images[imageIndex] : nil

      return Attached(pick: pick, image: image)
    }

    return Split(text: parsed.text, images: plain, picks: attached)
  }

  private static func componentsFramework(_ label: String) -> String? {
    let pattern = /^Components \(([A-Za-z0-9_]+)\)\z/.matchingSemantics(.unicodeScalar)

    return label.wholeMatch(of: pattern).map { String($0.output.1) }
  }

  private static func line(_ details: String, label: String) -> String? {
    let prefix = "\(label): "

    for entry in details.components(separatedBy: "\n") where entry.unicodeScalars.starts(with: prefix.unicodeScalars) {
      return String(entry.unicodeScalars.dropFirst(prefix.unicodeScalars.count))
    }

    return nil
  }

  private static func unattribute(_ value: String) -> String {
    value
      .replacingOccurrences(of: "&quot;", with: "\"", options: .literal)
      .replacingOccurrences(of: "&amp;", with: "&", options: .literal)
  }
}

struct BrowserPickRules: Decodable, Sendable {
  struct Receiver: Decodable, Sendable {
    let pollMs: Int
    let receiptMs: Int
    let receipts: Int
  }

  let most: Int
  let maxHtml: Int
  let measure: String
  let receiver: Receiver
}

extension BrowserPick {
  public static var most: Int { Contract.shared.browserPicks.most }
  public static var maxHtml: Int { Contract.shared.browserPicks.maxHtml }
  public static var measure: String { Contract.shared.browserPicks.measure }
}
