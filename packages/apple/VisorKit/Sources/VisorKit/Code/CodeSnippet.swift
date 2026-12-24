import Foundation

public struct CodeSnippet: Decodable, Sendable, Hashable, Identifiable {
  public let folder: String
  public let id: String
  public let label: String
  public let text: String
  public let content: String
}

extension [CodeSnippet] {
  public func adding(_ snippet: CodeSnippet) -> [CodeSnippet] {
    let others = filter { $0.label != snippet.label || $0.text != snippet.text }

    return (others + [snippet]).suffix(ServerLimits.server.snippets)
  }

  public func message(after typed: String) -> String {
    ([typed] + map(\.content)).filter { !$0.isEmpty }.joined(separator: "\n\n")
  }
}

public struct CodeReveal: Decodable, Sendable, Hashable {
  public let folder: String
  public let path: String
}
