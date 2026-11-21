import Foundation

/// Jira's rich text, Atlassian Document Format, as Markdown, the way `ticket-description.ts` writes it:
/// marks, links, mentions, lists, headings, quotes and code. Images and anything Markdown has no form
/// for keep only their text.
public enum ADF {
  private struct Node: Decodable {
    struct Mark: Decodable {
      let type: String
      let attrs: [String: JSONValue]?
    }

    let type: String
    let text: String?
    let attrs: [String: JSONValue]?
    let marks: [Mark]?
    let content: [Node]?
  }

  /// A ticket's description as Markdown: ADF when it's an ADF document, else the text as it is.
  public static func description(_ raw: String) -> String {
    guard raw.count < 2_000_000, raw.drop(while: \.isWhitespace).first == "{",
      let data = raw.data(using: .utf8), let document = try? JSONDecoder().decode(Node.self, from: data),
      document.type == "doc", document.content != nil
    else { return raw }

    return render(document).trimmingCharacters(in: .whitespacesAndNewlines)
  }

  private static func escape(_ text: String) -> String {
    var out = ""

    for character in text {
      if "\\`*[]<~|".contains(character) { out.append("\\") }

      out.append(character)
    }

    return out
  }

  private static func wrap(_ text: String, _ open: String, _ close: String? = nil) -> String {
    let inner = text.trimmingCharacters(in: .whitespaces)

    guard !inner.isEmpty else { return text }

    let before = String(text.prefix { $0 == " " })
    let after = String(String(text.reversed()).prefix { $0 == " " })

    return before + open + inner + (close ?? open) + after
  }

  private static func renderText(_ node: Node) -> String {
    let raw = node.text ?? ""
    let marks = Set((node.marks ?? []).map(\.type))
    var text = marks.contains("code") ? "`" + raw + "`" : escape(raw)

    if marks.contains("strike") { text = wrap(text, "~~") }

    if marks.contains("em") { text = wrap(text, "*") }

    if marks.contains("strong") { text = wrap(text, "**") }

    if let href = node.marks?.first(where: { $0.type == "link" })?.attrs?["href"]?.string,
      href.lowercased().hasPrefix("http")
    {
      text = wrap(text, "[", "](\(href.replacingOccurrences(of: " ", with: "%20")))")
    }

    return text
  }

  private static func inline(_ node: Node) -> String {
    (node.content ?? []).map(render).joined().trimmingCharacters(in: .whitespaces)
  }

  private static func children(_ node: Node) -> String { (node.content ?? []).map(render).joined() }

  private static func list(_ node: Node) -> String {
    let start = node.attrs?["order"]?.number.map { max(1, Int($0)) } ?? 1
    let items = (node.content ?? []).enumerated().map { index, item in
      let marker = node.type == "orderedList" ? "\(index + start)." : "-"
      let body = render(item).trimmingCharacters(in: .whitespacesAndNewlines)
        .replacingOccurrences(of: "\n", with: "\n" + String(repeating: " ", count: marker.count + 1))

      return "\(marker) \(body)"
    }

    return items.joined(separator: "\n") + "\n\n"
  }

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

  private static func render(_ node: Node) -> String {
    switch node.type {
    case "text": return renderText(node)
    case "hardBreak": return "  \n"
    case "rule": return "---\n\n"
    case "codeBlock":
      let text = (node.content ?? []).compactMap(\.text).joined()

      return "```\(node.attrs?["language"]?.string ?? "")\n\(text)\n```\n\n"
    case "bulletList", "orderedList": return list(node)
    case "paragraph":
      let text = inline(node)

      return text.isEmpty ? "" : text + "\n\n"
    case "listItem": return item(node)
    case "heading":
      let level = min(6, max(1, Int(node.attrs?["level"]?.number ?? 2)))

      return String(repeating: "#", count: level) + " " + inline(node) + "\n\n"
    case "blockquote":
      let text = children(node).trimmingCharacters(in: .whitespacesAndNewlines)

      return text.split(separator: "\n", omittingEmptySubsequences: false).map { "> " + $0 }.joined(separator: "\n")
        + "\n\n"
    case "mention": return escape(node.attrs?["text"]?.string ?? "")
    case "inlineCard":
      guard let url = node.attrs?["url"]?.string else { return "" }

      return url.lowercased().hasPrefix("http") ? "<\(url)>" : escape(url)
    case "emoji": return node.attrs?["text"]?.string ?? node.attrs?["shortName"]?.string ?? ""
    default:
      let text = (node.text.map(escape) ?? "") + children(node)

      return ["doc", "panel", "tableRow", "tableCell", "tableHeader"].contains(node.type) ? text + "\n\n" : text
    }
  }
}
