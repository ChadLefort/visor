import Foundation

struct ArtifactWords: Decodable, Sendable {
  let saved: String
  let kinds: [String: String]
  let inline: InlineArtifactRules
}

public struct InlineArtifactRules: Decodable, Sendable {
  public static var shared: Self { Contract.shared.artifacts.inline }

  public let message: String
  public let startHeight: Double
  public let maxHeight: Double
  public let settleMs: Int
}

public struct ArtifactSummary: Decodable, Sendable, Hashable, Identifiable {
  public enum Kind: String, OpenEnum, Sendable, Hashable, CaseIterable {
    case html, markdown, svg, mermaid, other

    public init(unknown: String) { self = .other }
  }

  public let id: String
  public let title: String
  public let kind: Kind
  public let versions: [Int]
  public let updatedAt: String

  public var kindLabel: String { Contract.shared.artifacts.kinds[kind.rawValue] ?? "Artifact" }
  public var updated: Date? { ISO8601.date(updatedAt) }
}

public struct ClaudeArtifact: Identifiable, Decodable, Sendable, Hashable {
  public let id: String
  public let title: String
  public let url: String

  public init(id: String, title: String, url: String) {
    self.id = id
    self.title = title
    self.url = url
  }

  public var destination: URL? {
    guard let parsed = URL(string: url), parsed.scheme?.lowercased() == "https",
      parsed.host()?.lowercased() == "claude.ai"
    else { return nil }

    return parsed
  }
}

public struct SavedArtifact: Sendable, Hashable {
  public let id: String
  public let title: String
  public let version: Int
  public let inline: Bool

  public init?(_ call: ToolCall) {
    guard call.name == "create_artifact", let result = call.result, !call.failed,
      let saved = Contract.regex(Contract.shared.artifacts.saved),
      let match = ToolPresentation.readable(result.text).firstMatch(of: saved),
      let title = match.output[1].substring, let id = match.output[2].substring,
      let version = match.output[3].substring.flatMap({ Int($0) })
    else { return nil }

    self.id = String(id)
    self.title = String(title)
    self.version = version
    inline = match.output[4].substring != nil
  }

  public func summary(in artifacts: [ArtifactSummary]) -> ArtifactSummary? {
    artifacts.first { $0.id == id && $0.versions.contains(version) }
  }
}

extension VisorClient {
  public static func artifactPath(_ key: String, _ id: String, version: Int?) -> String {
    conversationPath(key, "artifacts/\(escape(id))") + (version.map { "?version=\($0)" } ?? "")
  }

  public static func inlineArtifactPath(_ key: String, _ id: String, version: Int) -> String {
    artifactPath(key, id, version: version) + "&inline=1"
  }

  public func deleteArtifact(_ key: String, _ id: String) async throws {
    try await send(Self.artifactPath(key, id, version: nil) + "/delete")
  }

  public func address(_ path: String) -> URL? { URL(string: path, relativeTo: server.origin)?.absoluteURL }
}
