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

public enum OutlineRailLayoutMath {
  public static let tickSide: Double = 24
  public static let maxRailHeight: Double = 120

  public static func railHeight(count: Int) -> Double {
    min(Double(max(count, 0)) * tickSide, maxRailHeight)
  }

  public static func maxScroll(count: Int, viewport: Double) -> Double {
    max(0, Double(max(count, 0)) * tickSide - max(viewport, 0))
  }

  public static func clampedScroll(_ offset: Double, count: Int, viewport: Double) -> Double {
    min(max(offset, 0), maxScroll(count: count, viewport: viewport))
  }

  public static func scrollCentering(index: Int, count: Int, viewport: Double) -> Double {
    guard count > 0, index >= 0, index < count else { return 0 }

    let center = (Double(index) + 0.5) * tickSide

    return clampedScroll(center - viewport / 2, count: count, viewport: viewport)
  }

  public static func visibleRange(scrollY: Double, viewport: Double, count: Int) -> Range<Int> {
    guard count > 0, viewport > 0 else { return 0..<0 }

    let first = max(0, Int(floor(scrollY / tickSide)))
    let last = min(count, Int(ceil((scrollY + viewport) / tickSide)))

    return first < last ? first..<last : 0..<0
  }

  public static func tickIndex(atY y: Double, scrollY: Double, count: Int) -> Int? {
    guard count > 0 else { return nil }

    let contentY = y + scrollY

    guard contentY >= 0 else { return nil }

    let index = Int(floor(contentY / tickSide))

    return index >= 0 && index < count ? index : nil
  }

  public static func trailingInset(pane: Double, column: Double, minInset: Double, maxInset: Double) -> Double {
    let gutter = (pane - column) / 2

    return min(max((gutter - tickSide) / 2, minInset), maxInset)
  }

  public static func activeMarkID(in marks: [OutlineMark], atLatest: Bool, readingMark: String?) -> String? {
    atLatest ? marks.last?.id : (readingMark ?? marks.first?.id)
  }
}
