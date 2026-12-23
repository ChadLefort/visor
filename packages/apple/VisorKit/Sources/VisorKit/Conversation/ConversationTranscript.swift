import Foundation

public actor ConversationTranscript {
  public struct Update: Sendable {
    public let snapshot: ConversationSnapshot?
    public let partial: String
    public let items: [TimelineItem]?
    public let replies: LiveReplies?
    public let voiceRoles: VoiceRoles?
    public let newVoiceReply: String?

    public func merging(over earlier: Update) -> Update {
      Update(
        snapshot: snapshot ?? earlier.snapshot, partial: partial, items: items ?? earlier.items,
        replies: replies ?? earlier.replies, voiceRoles: voiceRoles ?? earlier.voiceRoles,
        newVoiceReply: newVoiceReply ?? earlier.newVoiceReply)
    }
  }

  public enum Outcome: Sendable {
    case updated(Update)
    case restart
    case unreadable(String)
  }

  private var feed = ConversationFeed()
  private var timeline = TimelineBuilder()
  private var earlier: [Message] = []
  private var keepsSlid = false
  private var slid: [Message] = []
  private var latest: [Message] = []
  private var shown: [Message] = []
  private var replies: LiveReplies?
  private var voiceRoles = VoiceRoles.none
  private var rolesRead = false
  private var rolesStale = true
  private var lastSettled: Bool?

  public init() {}

  public func reset() { feed.reset() }

  public func revisit() {
    earlier = []
    slid = []
    keepsSlid = false
    replies = nil
    rolesRead = false
  }

  public func keepSlidMessages(_ keep: Bool) { keepsSlid = keep }

  public func receive(_ event: ServerSentEvent) -> Outcome? {
    guard !Task.isCancelled else { return nil }

    switch feed.receive(event) {
    case .ignored: return nil
    case .restart: return .restart
    case .unreadable(let summary): return .unreadable(summary)
    case .updated: break
    }

    guard let snapshot = feed.snapshot else { return nil }

    let partialOnly = feed.change == .partial

    if feed.change == .messages { slide(snapshot.messages) }

    let nextReplies =
      partialOnly && replies?.partial != nil && !snapshot.partial.isEmpty ? nil : follow(snapshot)

    return .updated(update(snapshot, whole: !partialOnly, rebuilds: !partialOnly, replies: nextReplies))
  }

  public func showEarlier(_ messages: [Message]) -> Update? {
    earlier = messages
    reshow()

    return feed.snapshot.map { update($0, whole: false, rebuilds: true, replies: nil) }
  }

  private func update(
    _ snapshot: ConversationSnapshot, whole: Bool, rebuilds: Bool, replies: LiveReplies?
  ) -> Update {
    let changed = rebuilds && timeline.update(shown, tools: snapshot.tools)
    let settled = snapshot.ticket.status != .running && snapshot.partial.isEmpty
    let roles = !rolesRead || rolesStale || settled != lastSettled ? readVoiceRoles(settled: settled) : nil

    return Update(
      snapshot: whole ? snapshot : nil, partial: snapshot.partial, items: changed ? timeline.items : nil,
      replies: replies, voiceRoles: roles?.roles, newVoiceReply: roles?.reply)
  }

  private func follow(_ snapshot: ConversationSnapshot) -> LiveReplies? {
    let next =
      replies?.following(snapshot.messages, partial: snapshot.partial)
      ?? LiveReplies(opening: snapshot.messages, partial: snapshot.partial)

    guard next != replies else { return nil }

    replies = next

    return next
  }

  private func slide(_ messages: [Message]) {
    if keepsSlid {
      let ids = Set(messages.map(\.id))

      slid += latest.filter { !ids.contains($0.id) }
    }

    latest = messages
    reshow()
  }

  private func reshow() {
    var seen = Set<String>()

    shown = (earlier + slid + latest).filter { seen.insert($0.id).inserted }
    rolesStale = true
  }

  private func readVoiceRoles(settled: Bool) -> (roles: VoiceRoles?, reply: String?) {
    let next = VoiceRoles(shown, settled: settled)
    let opening = !rolesRead

    rolesRead = true
    rolesStale = false
    lastSettled = settled

    guard next != voiceRoles else { return (nil, nil) }

    let reply = !opening && next.reply != voiceRoles.reply ? next.reply : nil

    voiceRoles = next

    return (next, reply)
  }
}
