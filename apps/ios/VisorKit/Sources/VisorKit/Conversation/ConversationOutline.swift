import Foundation

public struct OutlineMark: Sendable, Hashable, Identifiable {
  public enum Kind: Sendable, Hashable {
    case owner
    case stage
  }

  public let id: String
  public let kind: Kind
  public let label: String
}

public enum ConversationOutline {
  public struct Source: Equatable {
    let messages: [Message]
    let stages: [TicketStage]

    public init(_ items: [TimelineItem], stages: [TicketStage]) {
      messages = items.compactMap { item in
        if case .message(let message) = item, message.role == .user { message } else { nil }
      }
      self.stages = stages
    }
  }

  public static func marks(_ items: [TimelineItem], stages: [TicketStage]) -> [OutlineMark] {
    items.compactMap { item in
      guard case .message(let message) = item, message.role == .user else { return nil }

      if message.isInstructions, let workflow = message.workflow {
        let stage = stages.first { $0.id == workflow.stage }?.name ?? Ticket.fallbackStageName(workflow.stage)
        let ticket = workflow.ticket.map { "\($0.key): \($0.summary)" } ?? "Stage instructions"

        return OutlineMark(id: item.id, kind: .stage, label: "Workflow · \(stage): \(preview(ticket))")
      }

      guard message.source == nil else { return nil }

      return OutlineMark(id: item.id, kind: .owner, label: "User: \(preview(ownerText(message.text)))")
    }
  }

  private static func ownerText(_ text: String) -> String {
    let picked = MessagePick.messagePicks(text)

    if !picked.picks.isEmpty {
      let rest = picked.text.isEmpty ? [] : [ownerText(picked.text)]

      return (rest + picked.picks.map { "🎯 \($0.source ?? $0.selector ?? $0.page)" })
        .filter { !$0.isEmpty }.joined(separator: " ")
    }

    let read = UploadedFile.messageFiles(text)

    if !read.files.isEmpty {
      return ([read.text] + read.files.map { "📎 \($0.name)" }).filter { !$0.isEmpty }.joined(separator: " ")
    }

    if let skill = skillCommand(read.text) { return skill }

    return VoiceNote(read.text).map { "🎙️ \($0.words)" } ?? hidingCommentIds(read.text)
  }

  private static func skillCommand(_ text: String) -> String? {
    guard let block = Contract.regex(Contract.shared.skillBlock), let match = text.wholeMatch(of: block),
      let name = match.output[1].substring, !name.isEmpty, match.output[2].substring?.isEmpty == false
    else { return nil }

    let request = match.output[4].substring.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) } ?? ""
    let command = "/" + SlashCommandWords.skill(String(name))

    return request.isEmpty ? command : "\(command) \(request)"
  }

  private static func hidingCommentIds(_ text: String) -> String {
    var shown =
      Contract.regex(Contract.shared.commentIds.line).map { line in
        text.replacing(line) { match in match.output[1].substring.map(String.init) ?? "" }
      } ?? text

    for hint in Contract.shared.commentIds.hints {
      if let range = shown.range(of: "\n" + hint) { shown.removeSubrange(range) }
    }

    return shown
  }

  private static func preview(_ text: String) -> String {
    let line = text.split(whereSeparator: \.isWhitespace).joined(separator: " ")

    guard !line.isEmpty else { return "Empty message" }

    return line.count > 100 ? "\(line.prefix(100))…" : line
  }
}
