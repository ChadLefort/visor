import Foundation

/// A sent message as its bubble shows it: without the contents of the files it mentions, which the server put behind
/// its text for the agent.
public struct SentMessage: Sendable, Equatable {
  private struct File: Decodable { let path: String }

  public let text: String
  public let files: [String]

  public init(_ sent: String) {
    let heading = MentionRules.shared.fileContext + "\n"
    let start =
      sent.hasPrefix(heading) ? sent.startIndex : sent.range(of: "\n\n" + heading, options: .backwards)?.lowerBound

    guard let start, let body = sent.range(of: heading, range: start..<sent.endIndex)?.upperBound,
      let read = try? JSONDecoder().decode([File].self, from: Data(sent[body...].utf8))
    else {
      text = sent
      files = []

      return
    }

    let paths = read.map(\.path)
    let written = String(sent[..<start])
    let named = MentionSources.files(paths, namedIn: written)
    let rest = paths.filter { !named.contains($0) }.map { "@" + $0 }

    text = [written, rest.joined(separator: " ")].filter { !$0.isEmpty }.joined(separator: "\n\n")
    files = paths
  }
}
