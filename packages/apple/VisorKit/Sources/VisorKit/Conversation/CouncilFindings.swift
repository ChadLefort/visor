import Foundation

public struct CouncilFinding: Decodable, Sendable, Hashable, Identifiable {
  public enum Tone: String, Decodable, Sendable { case danger, warning, muted }

  public let index: Int
  public let severity: String
  public let path: String?
  public let text: String
  public let source: String?

  public var id: Int { index }
  public var tone: Tone { Self.tone(severity) }

  static func tone(_ severity: String) -> Tone {
    let word = severity.lowercased()

    if word.hasPrefix("critical") { return .danger }

    return word.hasPrefix("important") ? .warning : .muted
  }

  public static func fixMessage(_ council: String, _ findings: [CouncilFinding]) -> String {
    let lines = findings.map { finding in
      let path = finding.path.map { "`\($0)` " } ?? ""
      let source = finding.source.map { " (Source: \($0))" } ?? ""

      return "- **\(finding.severity)** \(path)\(finding.text)\(source)"
    }

    return (["Fix these findings from the \(council) council:", ""] + lines).joined(separator: "\n")
  }
}

public enum CouncilReportBlock: Sendable, Hashable {
  case markdown(String)
  case findings([CouncilFinding])

  public static func read(_ text: String) -> [CouncilReportBlock] {
    let lines = text.components(separatedBy: "\n")
    var blocks: [CouncilReportBlock] = []
    var markdown: [String] = []
    var count = 0
    var line = 0

    func flush() {
      if markdown.contains(where: { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }) {
        blocks.append(.markdown(markdown.joined(separator: "\n")))
      }

      markdown = []
    }

    while line < lines.count {
      guard let start = start(of: lines[line]) else {
        markdown.append(lines[line])
        line += 1

        continue
      }

      var end = line + 1

      while end < lines.count, lines[end].firstMatch(of: /^\s+\S/) != nil, self.start(of: lines[end]) == nil {
        end += 1
      }

      let body = ([start.body] + lines[(line + 1)..<end]).map { $0.trimmingCharacters(in: .whitespaces) }
      let finding = finding(count, start.severity, body.filter { !$0.isEmpty }.joined(separator: " "))

      flush()
      count += 1
      line = end

      if case .findings(let earlier)? = blocks.last {
        blocks[blocks.count - 1] = .findings(earlier + [finding])
      } else {
        blocks.append(.findings([finding]))
      }
    }

    flush()

    return blocks
  }

  private static func start(of line: String) -> (severity: String, body: String)? {
    let ticked = /^\s*[-*]\s+\[[ xX]\]\s+\*\*([^*]+?)\*\*:?\s*(?!\s)(.*)$/
    let severe = /^\s*[-*]\s+\*\*((?:critical|important|major|minor|high|medium|low|nit)[^*]*?)\*\*:?\s*(?!\s)(.*)$/

    guard let match = line.wholeMatch(of: ticked) ?? line.wholeMatch(of: severe.ignoresCase()) else { return nil }

    return (String(match.1), String(match.2))
  }

  private static func finding(_ index: Int, _ severity: String, _ body: String) -> CouncilFinding {
    let path = body.prefixMatch(of: /`([^`]+)`\s*/)
    let rest = path.map { body[$0.range.upperBound...] } ?? body[...]
    let source = source(in: rest)
    let text = source.map { rest[..<$0.range.lowerBound] } ?? rest

    return CouncilFinding(
      index: index, severity: severity.trimmingCharacters(in: .whitespaces), path: path.map { String($0.1) },
      text: text.trimmingCharacters(in: .whitespaces),
      source: source.map { $0.1.trimmingCharacters(in: .whitespaces) })
  }

  private static func source(in text: Substring) -> Regex<(Substring, Substring)>.Match? {
    guard let closed = text.firstMatch(of: /\)\s*(?:\.\s*)?$/) else { return nil }

    let before = text[..<closed.range.lowerBound]
    let from = before.lastIndex(of: ")").map { before.index(after: $0) } ?? before.startIndex

    return before[from...].firstMatch(of: /\(Source:([^)]+)$/.ignoresCase())
  }
}
