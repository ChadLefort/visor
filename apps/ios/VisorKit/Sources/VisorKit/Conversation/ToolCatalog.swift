import Foundation

public struct ToolInfo: Decodable, Sendable, Hashable {
  public let label: String?
  public let kind: String?
  public let icon: String?
  public let batch: String?
  public let role: String?
  public let standalone: Bool?
  public let standaloneActions: [String]?
  public let hidden: Bool?
  public let hiddenUnless: String?
  public let attachment: Bool?
  public let actionLabels: [String: String]?
}

struct SavedTool: Decodable, Sendable {
  let name: String
  let action: String?
  let flags: [String: Bool]?
}

public enum ToolCatalog {
  private static var file: Contract { Contract.shared }

  static func current(_ name: String) -> String {
    file.renamed[name]?.name ?? name
  }

  public static func info(_ name: String) -> ToolInfo? {
    file.tools[current(name)]
  }

  static func flag(_ message: Message, _ flag: String) -> Bool? {
    file.renamed[message.toolName ?? ""]?.flags?[flag] ?? JSONValue.parse(message.toolArguments ?? "")?[flag]?.bool
  }

  public static func hidden(_ message: Message) -> Bool {
    guard let info = info(message.toolName ?? "") else { return false }

    return info.hidden == true || info.hiddenUnless.map { flag(message, $0) == false } ?? false
  }

  // oxlint-disable-next-line visor/comments
  /// Whether an `ask` call waits for the owner, or nil for any other tool. Questions from other
  /// agents' transcripts carry no flag, and every one of them waits.
  static func waits(_ message: Message) -> Bool? {
    guard current(message.toolName ?? "") == "ask" else { return nil }

    return flag(message, "waiting") != false
  }

  public static func action(_ message: Message) -> String? {
    action(message.toolName ?? "", arguments: message.toolArguments ?? "")
  }

  static func action(_ name: String, arguments: String) -> String? {
    file.renamed[name]?.action ?? JSONValue.parse(arguments)?["action"]?.string
  }

  public static func label(_ name: String, arguments: String) -> String? {
    let info = info(name)

    return action(name, arguments: arguments).flatMap { info?.actionLabels?[$0] } ?? info?.label
  }

  public static func mcpParts(_ name: String) -> (server: String, tool: String)? {
    guard name.hasPrefix("mcp__") else { return nil }

    let rest = name.dropFirst(5)

    guard let split = rest.range(of: "__"), !rest[..<split.lowerBound].isEmpty else { return nil }

    return (String(rest[..<split.lowerBound]), String(rest[split.upperBound...]))
  }

  public static func kind(_ name: String) -> String {
    info(name)?.kind ?? (name.hasPrefix("mcp__") ? "mcp" : "other")
  }
}
