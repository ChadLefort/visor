import Foundation

/// GitHub comments mix HTML into their Markdown, which GitHub draws. This keeps the safe part as
/// Markdown the app draws itself, so no HTML or script ever runs: links keep only http and https,
/// pictures become their alt text so nothing loads unasked, and other tags keep just their text.
/// Code, fenced or inline, stays as written.
public enum GitHubHTML {
  /// A comment cut where its `<details>` sections fold, each of those cut the same way inside.
  public indirect enum Section: Equatable, Sendable {
    case text(String)
    case details(summary: String, open: Bool, sections: [Section])
  }

  public static func sections(_ text: String) -> [Section] {
    var found: [Section] = []
    var rest = Substring(text)

    func keep(_ part: Substring) {
      let text = markdown(String(part))

      if !text.isEmpty { found.append(.text(text)) }
    }

    while let (open, close) = firstDetails(rest) {
      keep(rest[..<open.lowerBound])

      let inside = rest[open.upperBound..<(close?.lowerBound ?? rest.endIndex)]
      let summary = inside.firstMatch(of: /(?i)<summary\b[^>]*>([\s\S]*?)<\/summary\s*>/)
      let body = summary.map { inside[$0.range.upperBound...] } ?? inside
      let attributes = rest[open]

      found.append(
        .details(
          // What a browser labels one without a summary.
          summary: summary.map { markdown(String($0.output.1)) }.flatMap { $0.isEmpty ? nil : $0 } ?? "Details",
          open: attributes.firstMatch(of: /(?i)\sopen\b/) != nil,
          sections: sections(String(body))))
      rest = rest[(close?.upperBound ?? rest.endIndex)...]
    }

    keep(rest)

    return found
  }

  /// The first `<details>` outside code, and the tag closing it, if any does.
  private static func firstDetails(_ text: Substring) -> (Range<Substring.Index>, Range<Substring.Index>?)? {
    let code = text.ranges(of: /```[\s\S]*?(?:```|\z)|`[^`\n]+`/)
    let tags = text.matches(of: /(?i)<(\/?)details\b[^>]*>/).filter { tag in
      !code.contains { $0.overlaps(tag.range) }
    }

    guard let open = tags.firstIndex(where: { $0.output.1.isEmpty }) else { return nil }

    var depth = 0

    for tag in tags[open...] {
      depth += tag.output.1.isEmpty ? 1 : -1

      if depth == 0 { return (tags[open].range, tag.range) }
    }

    return (tags[open].range, nil)
  }

  public static func markdown(_ text: String) -> String {
    var result = ""
    var rest = Substring(text)

    while let code = rest.firstRange(of: /```[\s\S]*?(?:```|\z)|`[^`\n]+`/) {
      result += convert(rest[..<code.lowerBound])
      result += rest[code]
      rest = rest[code.upperBound...]
    }

    return (result + convert(rest)).replacing(/\n{3,}/, with: "\n\n").trimmingCharacters(in: .whitespacesAndNewlines)
  }

  private static let hidden: Set<String> = ["script", "style", "template", "iframe", "object", "noscript"]

  private static func convert(_ html: Substring) -> String {
    guard html.contains("<") || html.contains("&") else { return String(html) }

    var writer = Writer()
    var rest = html

    while let tag = rest.firstMatch(of: /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/) {
      writer.text(decode(rest[..<tag.range.lowerBound]))
      rest = rest[tag.range.upperBound...]

      guard let found = tag.output.2 else { continue }

      let name = found.lowercased()
      let closing = tag.output.1 == "/"

      if hidden.contains(name), !closing {
        if let end = rest.range(of: "</\(name)", options: .caseInsensitive),
          let after = rest[end.upperBound...].firstIndex(of: ">")
        {
          rest = rest[rest.index(after: after)...]
        } else {
          rest = rest[rest.endIndex...]
        }

        continue
      }

      writer.tag(name, closing: closing, attributes: tag.output.3 ?? "")
    }

    writer.text(decode(rest))

    return writer.finished
  }

  private static func decode(_ text: Substring) -> String {
    guard text.contains("&") else { return String(text) }

    return String(text).replacing(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/) { match in
      let entity = match.output.1

      switch entity.lowercased() {
      case "amp": return "&"
      case "lt": return "<"
      case "gt": return ">"
      case "quot": return "\""
      case "apos", "#39": return "'"
      case "nbsp": return " "
      default:
        let number =
          entity.hasPrefix("#x") || entity.hasPrefix("#X")
          ? UInt32(entity.dropFirst(2), radix: 16) : entity.hasPrefix("#") ? UInt32(entity.dropFirst()) : nil

        return number.flatMap(Unicode.Scalar.init).map { String(Character($0)) } ?? String(match.output.0)
      }
    }
  }

  fileprivate static func attribute(_ name: String, in attributes: Substring) -> String? {
    let pattern = try? Regex("(?i)\\b\(name)\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))")

    guard let pattern, let match = attributes.firstMatch(of: pattern) else { return nil }

    return (1...3).lazy.compactMap { match.output[$0].substring.map(String.init) }.first
  }
}

/// Writes Markdown as tags open and close. A link or a table cell gathers its text in a frame of its
/// own, so it can be wrapped or placed once it closes.
private struct Writer {
  enum Kind {
    case root
    case link(String?)
    case cell
  }

  private var frames: [(kind: Kind, text: String)] = [(.root, "")]
  private var tables: [[[String]]] = []
  private var lists: [Int?] = []
  private var preformatted = false

  var finished: String { frames[0].text }

  private var inCell: Bool {
    if case .cell = frames.last?.kind { true } else { false }
  }

  mutating func text(_ text: String) {
    // Between a table's cells there's only the markup's own spacing.
    guard tables.isEmpty || frames.count > 1 else { return }

    write(inCell ? text.replacing(/\s+/, with: " ") : text)
  }

  mutating func tag(_ name: String, closing: Bool, attributes: Substring) {
    switch name {
    case "a":
      link(closing: closing, attributes: attributes)
    case "img":
      if let alt = GitHubHTML.attribute("alt", in: attributes), !alt.isEmpty { write(alt) }
    case "table", "tr", "td", "th":
      table(name, closing: closing)
    case "strong", "b":
      write("**")
    case "em", "i":
      write("*")
    case "code" where !preformatted:
      write("`")
    case "pre":
      block()
      write(closing ? "\n```" : "```\n")
      preformatted = !closing
      block()
    case "br":
      write(inCell ? " " : "\n")
    case "hr":
      block()
      write("---")
      block()
    case "h1", "h2", "h3", "h4", "h5", "h6":
      block()
      if !closing { write(String(repeating: "#", count: Int(name.dropFirst()) ?? 1) + " ") }
    case "ul", "ol":
      if closing { _ = lists.popLast() } else { lists.append(name == "ol" ? 0 : nil) }
      block()
    case "li" where !closing:
      write("\n")

      if let number = lists.last ?? nil {
        lists[lists.count - 1] = number + 1
        write("\(number + 1). ")
      } else {
        write("- ")
      }
    case "summary":
      if closing {
        write("**")
        block()
      } else {
        block()
        write("**")
      }
    case "blockquote":
      block()
      if !closing { write("> ") }
    case "p", "div", "details", "section", "article", "header", "footer":
      block()
    default:
      break
    }
  }

  private mutating func link(closing: Bool, attributes: Substring) {
    guard closing else {
      let href = GitHubHTML.attribute("href", in: attributes).flatMap { href -> String? in
        let lowered = href.lowercased()

        return lowered.hasPrefix("https://") || lowered.hasPrefix("http://") ? href : nil
      }

      frames.append((.link(href), ""))

      return
    }

    guard frames.count > 1, case .link(let href) = frames.last?.kind else { return }

    let label = frames.removeLast().text.trimmingCharacters(in: .whitespaces)

    if let href, !label.isEmpty { write("[\(label)](\(href))") } else { write(label) }
  }

  private mutating func table(_ name: String, closing: Bool) {
    switch name {
    case "table" where closing:
      guard let rows = tables.popLast()?.filter({ !$0.isEmpty }), let header = rows.first else { return }

      let width = rows.map(\.count).max() ?? header.count
      let line = { (cells: [String]) in
        "| " + (cells + Array(repeating: "", count: width - cells.count)).joined(separator: " | ") + " |"
      }

      block()
      write(
        ([line(header), line(Array(repeating: "---", count: width))] + rows.dropFirst().map(line)).joined(
          separator: "\n"))
      block()
    case "table":
      tables.append([])
    case "tr":
      if !closing, !tables.isEmpty { tables[tables.count - 1].append([]) }
    default:
      if closing {
        guard inCell else { return }

        let cell = frames.removeLast().text.trimmingCharacters(in: .whitespaces).replacing("|", with: "\\|")

        if !tables.isEmpty, !tables[tables.count - 1].isEmpty {
          tables[tables.count - 1][tables[tables.count - 1].count - 1].append(cell)
        }
      } else if !tables.isEmpty {
        frames.append((.cell, ""))
      }
    }
  }

  private mutating func write(_ text: String) {
    frames[frames.count - 1].text += text
  }

  private mutating func block() {
    guard frames.count == 1 else { return write(" ") }

    let trimmed = frames[0].text.replacing(/[ \t]+$/, with: "")

    frames[0].text = trimmed.isEmpty || trimmed.hasSuffix("\n\n") ? trimmed : trimmed + "\n\n"
  }
}
