import Foundation

/// Jira's rich text, Atlassian Document Format, as Markdown, the way `ticket-description.ts` writes it:
/// marks, links, mentions, lists, headings, quotes and code. Images and anything Markdown has no form
/// for keep only their text. `ticket-description.fixtures.json` holds the two to the same cases.
public enum ADF {
  private struct Node: Decodable {
    struct Mark: Decodable, Equatable {
      let type: String
      let attrs: [String: JSONValue]?
    }

    let type: String
    var version: Int? = nil
    var text: String? = nil
    var attrs: [String: JSONValue]? = nil
    var marks: [Mark]? = nil
    var content: [Node]? = nil
  }

  /// A ticket's description as Markdown: ADF when it's an ADF document, else the text as it is.
  public static func description(_ raw: String) -> String {
    guard raw.utf16.count <= 2_000_000, raw.drop(while: \.isWhitespace).first == "{",
      let data = raw.data(using: .utf8), let document = try? JSONDecoder().decode(Node.self, from: data),
      document.type == "doc", document.version == 1, document.content != nil
    else { return raw }

    return render(document).trimmingCharacters(in: .whitespacesAndNewlines)
  }

  private static func wordy(_ character: Character?) -> Bool {
    character.map { $0.isLetter || $0.isNumber } ?? false
  }

  // Only what Markdown would read as formatting anywhere in a line, so the text reads as written. An
  // underscore inside a word, like snake_case, is left alone, as Markdown does.
  private static func escape(_ text: String) -> String {
    let characters = Array(text)
    var out = ""

    for (index, character) in characters.enumerated() {
      let before = index > 0 ? characters[index - 1] : nil
      let after = index + 1 < characters.count ? characters[index + 1] : nil
      let entity = character == "&" && String(characters[(index + 1)...]).prefixMatch(of: /#?[A-Za-z0-9_]+;/) != nil

      if "\\`*[]<~|".contains(character) || entity || (character == "_" && !(wordy(before) && wordy(after))) {
        out.append("\\")
      }

      out.append(character)
    }

    return out
  }

  // What starts a heading, list, quote or underline at the start of a line, after any indent.
  private static func escapeLineStarts(_ text: String) -> String {
    text.split(separator: "\n", omittingEmptySubsequences: false).map { line in
      guard let start = line.prefixMatch(of: /([ \t]*)(?:([#>+=-])|([0-9]{1,9})([.)]))/) else { return String(line) }

      let rest = line[start.range.upperBound...]

      if let marker = start.2 { return "\(start.1)\\\(marker)\(rest)" }

      return "\(start.1)\(start.3 ?? "")\\\(start.4 ?? "")\(rest)"
    }
    .joined(separator: "\n")
  }

  private static func fence(_ text: String, minimum: Int) -> String {
    String(repeating: "`", count: max(minimum, text.matches(of: /`+/).map { $0.output.count + 1 }.max() ?? 0))
  }

  private static func literal(_ node: Node) -> String { (node.text ?? "") + (node.content ?? []).map(literal).joined() }

  // Markdown drops one space from each end of code that has both, and code can't touch its fence.
  private static func inlineCode(_ raw: String) -> String {
    let fence = fence(raw, minimum: 1)
    let spaced = raw.count >= 2 && raw.hasPrefix(" ") && raw.hasSuffix(" ")
    let pad =
      raw.hasPrefix("`") || raw.hasSuffix("`")
        || (spaced && !raw.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
      ? " " : ""

    return fence + pad + raw + pad + fence
  }

  // Markers can't open after or close before a space, so a run's edge spaces go outside them.
  private static func wrap(_ text: String, _ open: String, _ close: String? = nil) -> String {
    let before = String(text.prefix { $0.isWhitespace })
    let rest = text.dropFirst(before.count)
    let after = String(String(rest.reversed()).prefix { $0.isWhitespace }.reversed())
    let inner = rest.dropLast(after.count)

    return inner.isEmpty ? text : before + open + inner + (close ?? open) + after
  }

  private static func webLink(_ mark: Node.Mark) -> String? {
    guard mark.type == "link", let href = mark.attrs?["href"]?.string,
      href.lowercased().hasPrefix("http://") || href.lowercased().hasPrefix("https://")
    else { return nil }

    return href
  }

  // An address's parentheses could end the link early, so one with any goes in angle brackets.
  private static func destination(_ href: String) -> String {
    var address = ""

    for scalar in href.unicodeScalars {
      if CharacterSet.whitespacesAndNewlines.contains(scalar) || scalar == "<" || scalar == ">" {
        address += String(scalar).addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? ""
      } else {
        address.unicodeScalars.append(scalar)
      }
    }

    return address.contains(where: { $0 == "(" || $0 == ")" }) ? "<\(address)>" : address
  }

  // Code sits inside the other marks, and a link outside them all.
  private static func renderText(_ node: Node) -> String {
    let raw = node.text ?? ""
    let marks = Set((node.marks ?? []).map(\.type))
    var text = marks.contains("code") ? inlineCode(raw) : escape(raw)

    if marks.contains("strike") { text = wrap(text, "~~") }

    if marks.contains("em") { text = wrap(text, "*") }

    if marks.contains("strong") { text = wrap(text, "**") }

    if let href = (node.marks ?? []).lazy.compactMap(webLink).first {
      text = wrap(text, "[", "](\(destination(href)))")
    }

    return text
  }

  // Jira splits text into runs; neighbours with the same marks read as one run in Markdown.
  private static func merged(_ nodes: [Node]) -> [Node] {
    nodes.reduce(into: [Node]()) { merged, node in
      if let last = merged.last, last.type == "text", node.type == "text", (last.marks ?? []) == (node.marks ?? []) {
        merged[merged.count - 1].text = (last.text ?? "") + (node.text ?? "")
      } else {
        merged.append(node)
      }
    }
  }

  private static func inline(_ node: Node) -> String {
    merged(node.content ?? []).map(render).joined().trimmingCharacters(in: .whitespacesAndNewlines)
  }

  private static func children(_ node: Node) -> String { (node.content ?? []).map(render).joined() }

  private static func list(_ node: Node) -> String {
    let order = node.attrs?["order"]?.number
    let start = order.flatMap { $0 > 0 && $0 == $0.rounded() && $0 <= 9_007_199_254_740_991 ? Int($0) : nil } ?? 1
    let items = (node.content ?? []).enumerated().map { index, item in
      let marker = node.type == "orderedList" ? "\(index + start)." : "-"
      let body = render(item).trimmingCharacters(in: .whitespacesAndNewlines)
        .replacing(/\n(?=.)/, with: "\n" + String(repeating: " ", count: marker.count + 1))

      return "\(marker) \(body)"
    }

    return items.joined(separator: "\n") + "\n\n"
  }

  // A list right under an item's text stays tight against it, as people write nested lists.
  private static func item(_ node: Node) -> String {
    (node.content ?? []).map { child -> (list: Bool, text: String) in
      (
        child.type == "bulletList" || child.type == "orderedList",
        render(child).trimmingCharacters(in: .whitespacesAndNewlines)
      )
    }
    .filter { !$0.text.isEmpty }
    .enumerated()
    .map { index, part in index == 0 ? part.text : (part.list ? "\n" : "\n\n") + part.text }
    .joined() + "\n\n"
  }

  private static func heading(_ node: Node) -> String {
    let level = min(6, max(1, Int(node.attrs?["level"]?.number ?? 2)))
    var text = inline(node)

    // Hashes ending a heading would read as its closing marker.
    if let closing = text.firstMatch(of: /(?:^|\s)(#+)$/) { text.insert("\\", at: closing.1.startIndex) }

    return String(repeating: "#", count: level) + " " + text + "\n\n"
  }

  private static func code(_ node: Node) -> String {
    let text = literal(node)
    let fence = fence(text, minimum: 3)
    let language = node.attrs?["language"]?.string.flatMap {
      $0.wholeMatch(of: /[A-Za-z0-9_#+.-]{1,40}/) != nil ? $0 : nil
    }

    return "\(fence)\(language ?? "")\n\(text)\n\(fence)\n\n"
  }

  // A smart link, which Jira draws as a card with the page's title, keeps just its address.
  private static func card(_ node: Node) -> String {
    guard let url = node.attrs?["url"]?.string else { return "" }

    return url.wholeMatch(of: /(?i)https?:\/\/[^\s<>]+/) != nil ? "<\(url)>" : escape(url)
  }

  private static func render(_ node: Node) -> String {
    switch node.type {
    case "text": return renderText(node)
    case "hardBreak": return "  \n"
    // Every block ends in a blank line, so this can't read as underlining the one before.
    case "rule": return "---\n\n"
    case "codeBlock": return code(node)
    case "bulletList", "orderedList": return list(node)
    // An empty paragraph only spaces Jira's blocks apart, which Markdown's blank lines already do.
    case "paragraph":
      let text = inline(node)

      return text.isEmpty ? "" : escapeLineStarts(text) + "\n\n"
    case "listItem": return item(node)
    case "heading": return heading(node)
    case "blockquote":
      let text = children(node).trimmingCharacters(in: .whitespacesAndNewlines)

      return text.split(separator: "\n", omittingEmptySubsequences: false).map { "> " + $0 }.joined(separator: "\n")
        + "\n\n"
    case "mention": return escape(node.attrs?["text"]?.string ?? "")
    case "inlineCard": return card(node)
    case "emoji": return node.attrs?["text"]?.string ?? node.attrs?["shortName"]?.string ?? ""
    default:
      let text = (node.text.map(escape) ?? "") + children(node)

      return ["doc", "panel", "tableRow", "tableCell", "tableHeader"].contains(node.type) ? text + "\n\n" : text
    }
  }
}
