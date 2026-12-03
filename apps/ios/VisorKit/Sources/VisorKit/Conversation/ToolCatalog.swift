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
  public let attachment: Bool?
  public let actionLabels: [String: String]?
}

struct SavedTool: Decodable, Sendable {
  let name: String
  let action: String?
}

public enum ToolCatalog {
  private static var file: Contract { Contract.shared }

  public static func info(_ name: String) -> ToolInfo? {
    file.tools[file.renamed[name]?.name ?? name]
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
