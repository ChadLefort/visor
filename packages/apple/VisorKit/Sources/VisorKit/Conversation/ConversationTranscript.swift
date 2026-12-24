import Foundation

public actor ConversationTranscript {
  public struct Update: Sendable {
    public let snapshot: ConversationSnapshot?
    public let partial: String
    /// The running calls and commands, when all that changed is what they printed.
    public let tools: [LiveTool]?
    public let shells: [String: Message.ShellCommand]?
    public let hasEarlier: Bool
    public let items: [TimelineItem]?
    public let replies: LiveReplies?
    public let voiceRoles: VoiceRoles?
    public let newVoiceReply: String?

    public func merging(over earlier: Update) -> Update {
      Update(
        snapshot: snapshot ?? earlier.snapshot, partial: partial,
        tools: tools ?? (snapshot == nil ? earlier.tools : nil),
        shells: shells ?? (snapshot == nil ? earlier.shells : nil), hasEarlier: hasEarlier,
        items: items ?? earlier.items, replies: replies ?? earlier.replies,
        voiceRoles: voiceRoles ?? earlier.voiceRoles,
        newVoiceReply: newVoiceReply ?? earlier.newVoiceReply)
    }
  }

  public enum Outcome: Sendable {
    case updated(Update)
    case restart
    case unreadable(String)
  }

  /// The messages before the latest page: the older pages read, and what the latest page has let go of since.
  private struct Earlier {
    var before: String?
    var pages = 0
    var messages: [Message] = []
    var slid: [Message] = []
  }

  private var feed = ConversationFeed()
  private var timeline = TimelineBuilder()
  private var earlier: Earlier?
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
    earlier = nil
    replies = nil
    rolesRead = false
  }

  /// Where the next older page starts. The first ask fixes where the latest page starts, so what it
  /// lets go of from then on is kept.
  public func nextEarlier() -> String? {
    if earlier == nil, let before = feed.snapshot?.before { earlier = Earlier(before: before) }

    return earlier?.before
  }

  public func receive(_ event: ServerSentEvent) -> Outcome? {
    guard !Task.isCancelled else { return nil }

    switch feed.receive(event) {
    case .ignored: return nil
    case .restart: return .restart
    case .unreadable(let summary): return .unreadable(summary)
    case .updated: break
    }

    guard let snapshot = feed.snapshot else { return nil }

    let whole = feed.change != .partial && feed.change != .output

    if feed.change == .messages { slide(snapshot.messages) }

    let typesOn = feed.change == .partial && replies?.partial != nil && !snapshot.partial.isEmpty
    let nextReplies = typesOn || feed.change == .output ? nil : follow(snapshot)

    return .updated(update(snapshot, whole: whole, rebuilds: whole, replies: nextReplies))
  }

  public func showEarlier(_ page: EarlierMessages, before: String) -> Update? {
    guard var earlier, earlier.before == before else { return nil }

    earlier.before = page.before
    earlier.pages += 1
    earlier.messages = page.messages + earlier.messages
    self.earlier = earlier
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
      snapshot: whole ? snapshot : nil, partial: snapshot.partial,
      tools: feed.change == .output ? snapshot.tools : nil,
      shells: feed.change == .output ? snapshot.shells : nil, hasEarlier: hasEarlier(snapshot),
      items: changed ? timeline.items : nil, replies: replies, voiceRoles: roles?.roles,
      newVoiceReply: roles?.reply)
  }

  private func hasEarlier(_ snapshot: ConversationSnapshot) -> Bool {
    guard let earlier else { return snapshot.before != nil }

    return earlier.before != nil && earlier.pages < EarlierMessagesRules.shared.maxPages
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
    if earlier != nil {
      let ids = Set(messages.map(\.id))
      let slid = latest.filter { !ids.contains($0.id) }

      // Nothing says what came between two pages that share no message.
      if slid.count == latest.count { earlier = nil } else { earlier?.slid += slid }
    }

    latest = messages
    reshow()
  }

  private func reshow() {
    let messages = (earlier?.messages ?? []) + (earlier?.slid ?? []) + latest
    var seen = Set<String>()

    shown = messages.reversed().filter { seen.insert($0.id).inserted }.reversed()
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
