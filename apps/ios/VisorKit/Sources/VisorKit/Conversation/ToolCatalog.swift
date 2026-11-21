import Foundation

/// How a tool's calls show, from `contract.json`, which `tooling/ios-contract.ts` writes from
/// the catalog the web app uses.
public struct ToolInfo: Decodable, Sendable, Hashable {
  public let label: String?
  public let kind: String?
  public let icon: String?
  public let batch: String?
  public let role: String?
  public let standalone: Bool?
  public let hidden: Bool?
  public let attachment: Bool?
}

public enum ToolCatalog {
  private static var file: Contract { Contract.shared }

  /// Details for showing a call, including one saved under a tool name since retired.
  public static func info(_ name: String) -> ToolInfo? {
    file.tools[file.renamed[name] ?? name]
  }

  /// An MCP tool's server and its own name, from `mcp__server__tool`.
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
