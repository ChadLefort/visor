import Foundation

/// The background a side chat starts with, as the web app's `/btw` writes it in
/// `apps/app/src/web/side-chats/btw.ts`.
public enum SideChatContext {
  public static func make(_ ticket: Ticket, messages: [Message]) -> String {
    let recent =
      messages
      .filter {
        ($0.role == .user || $0.role == .assistant) && $0.shell == nil && !$0.isInstructions
          && !$0.text.trimmingCharacters(in: .whitespaces).isEmpty
      }
      .suffix(12)
      .map { message -> String in
        let said = message.text.trimmingCharacters(in: .whitespacesAndNewlines)

        return "\(message.role == .user ? "Owner" : "Visor"): \(said.count > 2000 ? said.prefix(2000) + "…" : said)"
      }

    var lines: [String] = []
    var length = 0

    for line in recent.reversed() {
      if length + line.count > 12_000 { break }

      lines.insert(line, at: 0)
      length += line.count
    }

    let path = ticket.isChat ? "/chat/\(ticket.key)" : "/development/\(ticket.key)"

    return [
      "The owner asked this in passing from the conversation \"\(ticket.summary)\" (\(ticket.key), \(path)). That conversation keeps going on its own and doesn't see this chat, so answer here.",
      (ticket.workspace ?? ticket.repository).map { "It works in \($0)." } ?? "",
      lines.isEmpty ? "" : "Its latest messages, oldest first:\n\n" + lines.joined(separator: "\n\n"),
    ].filter { !$0.isEmpty }.joined(separator: "\n\n")
  }
}
