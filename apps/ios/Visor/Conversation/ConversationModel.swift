import Foundation
import Observation
import VisorKit

@Observable
final class ConversationModel {
  let key: String
  let instance: LinkMember?
  private(set) var client: VisorClient?
  private(set) var unreachable: String?
  private(set) var snapshot: ConversationSnapshot?
  private(set) var partial = ""
  private(set) var sendRevision = 0
  private(set) var items: [TimelineItem] = []
  private(set) var status: StreamStatus = .connecting
  private(set) var earlier: [Message] = []
  private(set) var moreEarlier: Bool?
  private(set) var loadingEarlier = false
  private(set) var earlierAnchor: String?
  private(set) var earlierRevision = 0
  @ObservationIgnored private var earlierPages = 0
  // Once earlier pages show, messages that slide out of the snapshot's window stay on screen, as on the web.
  @ObservationIgnored private var slid: [Message] = []
  @ObservationIgnored private var lastShown: [Message] = []

  private(set) var replies: LiveReplies?
  private(set) var voiceRoles = VoiceRoles.none
  private(set) var newVoiceReply: String?
  @ObservationIgnored private var rolesRead = false
  @ObservationIgnored private var lastSettled: Bool?
  @ObservationIgnored private var typings: [String: ReplyTyping] = [:]

  @ObservationIgnored private var feed = ConversationFeed()
  @ObservationIgnored private var stream: LiveStream?
  @ObservationIgnored private var shape: [String] = []
  @ObservationIgnored private weak var app: AppModel?
  @ObservationIgnored private var seenCompletion: String?

  init(key: String, instance: LinkMember? = nil) {
    self.key = key
    self.instance = instance
  }

  var ticket: Ticket? { snapshot?.ticket }
  var agent: AgentStatus? { snapshot?.agent }
  var working: Bool { snapshot.map { $0.responding || $0.ticket.status == .running } ?? false }
  var question: Question? { Message.openQuestion(snapshot?.messages ?? []) }
  var suggestedReplies: SuggestedReplies? {
    working || question != nil ? nil : Message.suggestedReplies(snapshot?.messages ?? [])
  }
  var permission: PermissionRequest? { snapshot?.permission }
  private(set) var answering: String?
  var quote: String?

  func start(_ app: AppModel) async {
    guard stream == nil else { return }

    self.app = app

    if let instance {
      do {
        client = try await app.linkedClient(instance)
        unreachable = nil
      } catch {
        unreachable = LinkedGroup.problem(error, instance: instance)

        return
      }
    } else {
      client = app.client
    }

    guard let client else { return }

    let stream = LiveStream(client: client, path: VisorClient.conversationPath(key, "events"))

    stream.start(
      onOpen: { [weak self] in await MainActor.run { self?.feed.reset() } },
      status: { [weak self] status in await MainActor.run { self?.status = status } },
      refused: { [weak self] error in await MainActor.run { self?.refused(error) } },
      handle: { [weak self] event in await MainActor.run { self?.receive(event) } })
    self.stream = stream
  }

  func stop() {
    stream?.stop()
    stream = nil
  }

  func reconnect() { stream?.reconnect() }

  func perform(_ what: String, _ action: @escaping (VisorClient) async throws -> Void) {
    guard let client, let app else { return }

    Task { await app.attempt(what, on: client, action) }
  }

  private func refused(_ error: VisorError) {
    stop()
    app?.failure = error.message
  }

  private func receive(_ event: ServerSentEvent) {
    switch feed.receive(event) {
    case .updated:
      guard let next = feed.snapshot else { return }

      let partialOnly = feed.lastWasPartialOnly && snapshot != nil

      if !partialOnly { snapshot = next }

      if partial != next.partial { partial = next.partial }

      follow(next)

      let changed = partialOnly ? false : rebuildIfChanged(next)
      let settled = next.ticket.status != .running && next.partial.isEmpty

      if !rolesRead || changed || settled != lastSettled {
        readVoiceRoles(next, settled: settled)
      }

      if !partialOnly { markSeen(next.ticket) }
    case .restart:
      stream?.restart()
    case .unreadable(let summary):
      stop()
      app?.failure = "This version of the app can't read this conversation (\(summary))."
    case .ignored:
      break
    }
  }

  private func follow(_ snapshot: ConversationSnapshot) {
    let next =
      replies?.following(snapshot.messages, partial: snapshot.partial)
      ?? LiveReplies(opening: snapshot.messages, partial: snapshot.partial)

    if next != replies { replies = next }
  }

  func typing(_ reply: LiveReply) -> ReplyTyping {
    if let typing = typings[reply.key] { return typing }

    let typing = ReplyTyping(fresh: reply.fresh)

    typings[reply.key] = typing

    return typing
  }

  private func rebuildIfChanged(_ snapshot: ConversationSnapshot) -> Bool {
    let next =
      [
        String(snapshot.messages.count), snapshot.messages.last?.id ?? "",
        snapshot.messages.last?.text.count.description ?? "",
      ]
      + snapshot.tools.map { "\($0.id):\($0.output.count)" }

    guard next != shape else { return false }

    shape = next
    rebuildItems(snapshot)

    return true
  }

  private func rebuildItems(_ snapshot: ConversationSnapshot) {
    let shown = Set(snapshot.messages.map(\.id))

    if earlierPages > 0 { slid += lastShown.filter { !shown.contains($0.id) } }

    lastShown = snapshot.messages

    items = Timeline.items(shownMessages(snapshot), tools: snapshot.tools)
  }

  private func shownMessages(_ snapshot: ConversationSnapshot) -> [Message] {
    var seen = Set<String>()

    return (earlier + slid + snapshot.messages).filter { seen.insert($0.id).inserted }
  }

  private func readVoiceRoles(_ snapshot: ConversationSnapshot, settled: Bool? = nil) {
    let isSettled = settled ?? (snapshot.ticket.status != .running && snapshot.partial.isEmpty)
    let next = VoiceRoles(shownMessages(snapshot), settled: isSettled)
    let opening = !rolesRead

    rolesRead = true
    lastSettled = isSettled

    guard next != voiceRoles else { return }

    if !opening, let reply = next.reply, reply != voiceRoles.reply { newVoiceReply = reply }

    voiceRoles = next
  }

  var hasEarlier: Bool { moreEarlier ?? (snapshot?.earlier == true) }

  func loadEarlier() {
    guard let client, !loadingEarlier else { return }

    earlierPages += 1
    loadingEarlier = true

    let pages = earlierPages

    Task {
      defer { loadingEarlier = false }

      var read: (messages: [Message], more: Bool)?

      await app?.attempt("Couldn't show earlier messages", on: client) { [key] in
        read = try await $0.earlierMessages(key, pages: pages)
      }

      guard let page = read else {
        earlierPages -= 1

        return
      }

      let anchorCandidates =
        items.prefix(3).compactMap { item -> String? in
          if case .message = item { item.id } else { nil }
        } + items.prefix(3).map(\.id)

      earlier = page.messages
      moreEarlier = page.more

      if let snapshot {
        rebuildItems(snapshot)
        readVoiceRoles(snapshot)
      }

      let existingIds = Set(items.map(\.id))

      earlierAnchor = anchorCandidates.first(where: { existingIds.contains($0) })
      earlierRevision += 1
    }
  }

  func consumeEarlierAnchor() {
    earlierAnchor = nil
  }

  // Marks the finished reply read once it's on screen. A snapshot's ticket doesn't say whether it's unread,
  // so a repeat mark is harmless; a failure isn't surfaced, as the next update marks it again.
  private func markSeen(_ ticket: Ticket) {
    guard let completion = ticket.completion?.id, completion != seenCompletion, let client else { return }

    seenCompletion = completion
    Task { [weak self] in
      do {
        try await client.markSeen(ticket.key, completion: completion)
      } catch {
        self?.seenCompletion = nil
      }
    }
  }

  // MARK: Actions

  func send(_ text: String, images: [ImageAttachment] = [], files: [UploadedFile] = []) {
    let content = UploadedFile.withFiles(text, files)

    sendRevision += 1
    perform("Couldn't send") { [key] in
      try await $0.sendMessage(content, images: images.isEmpty ? nil : images, to: key)
    }
  }

  func answer(_ text: String, to id: String) {
    sendAnswer(id: id, what: "Couldn't send") { [key] in try await $0.sendMessage(text, to: key) }
  }

  func answerPermission(_ option: String?, to request: PermissionRequest) {
    sendAnswer(id: request.id, what: "Couldn't answer") { [key] in
      try await $0.answerPermission(request.id, option: option, in: key)
    }
  }

  private func sendAnswer(id: String, what: String, _ action: @escaping (VisorClient) async throws -> Void) {
    guard answering != id, let client, let app else { return }

    answering = id

    Task {
      let sent: Void? = await app.attempt(what, on: client, action)

      if sent == nil && answering == id { answering = nil }
    }
  }

  func approve() {
    guard let stage = ticket?.stage else { return }

    perform("Couldn't approve") { [key, app] in try await app?.approve(key, stage: stage, on: $0) }
  }
  func stopTurn() { perform("Couldn't stop") { [key] in try await $0.stop(key) } }

  func setMode(_ mode: WorkflowMode) {
    perform("Couldn't change the mode") { [key] in
      try await $0.setMode(mode, of: key)
    }
  }

  func choose(model: ModelOption? = nil, thinking: ThinkingLevel? = nil, fast: Bool? = nil) {
    guard let agent else { return }

    let model = model ?? agent.model

    guard
      let body = model.settings(
        thinking: thinking ?? agent.thinkingLevel, fast: fast ?? (model.fast == true ? agent.fast : nil))
    else { return }

    perform("Couldn't change the model") { [key] in
      try await $0.choose(body, for: key)
    }
  }

  func compact(_ instructions: String) {
    perform("Couldn't compact") { [key] in
      try await $0.compact(key, instructions: instructions)
    }
  }

  func sendNow(_ pending: PendingMessage) {
    perform("Couldn't send it now") { [key] in
      try await $0.sendNow(pending.id, in: key)
    }
  }

  func withdraw(_ pending: PendingMessage, restore: @escaping (WithdrawnMessage) -> Void) {
    perform("Couldn't take it back") { [key] in restore(try await $0.withdraw(pending.id, from: key)) }
  }

  func addTodo(_ subject: String) {
    perform("Couldn't add the todo") { [key] in
      try await $0.addTodo(subject, in: key)
    }
  }

  func runShell(_ command: String) {
    guard !command.isEmpty else { return }

    perform("Couldn't run the command") { [key] in try await $0.runShell(command, in: key) }
  }

  func messageAgent(_ id: String, _ text: String) {
    perform("Couldn't message the agent") { [key] in try await $0.messageAgent(id, text, in: key) }
  }
}
