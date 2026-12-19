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
  private(set) var hasPartial = false
  private(set) var sendRevision = 0
  private(set) var items: [TimelineItem] = []
  private(set) var status: StreamStatus = .connecting
  private(set) var moreEarlier: Bool?
  private(set) var loadingEarlier = false
  @ObservationIgnored private var earlierPages = 0

  private(set) var replies: LiveReplies?
  private(set) var voiceRoles = VoiceRoles.none
  private(set) var newVoiceReply: String?
  @ObservationIgnored private var typings: [String: ReplyTyping] = [:]

  @ObservationIgnored private let transcript = ConversationTranscript()
  @ObservationIgnored private var stream: LiveStream?
  @ObservationIgnored private var resuming: Task<Void, Never>?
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
    working || question != nil
      ? nil : Message.suggestedReplies(snapshot?.messages ?? [], dismissed: ticket?.dismissedReplies)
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

    let stream = client.conversationStream(key)
    let transcript = transcript

    stream.start(
      onOpen: { await transcript.reset() },
      status: { [weak self] status in await MainActor.run { self?.status = status } },
      refused: { [weak self] error in await MainActor.run { self?.refused(error) } },
      handle: { [weak self] event in
        guard let outcome = await transcript.receive(event) else { return }

        await MainActor.run { self?.receive(outcome) }
      })
    self.stream = stream
  }

  func stop() {
    resuming?.cancel()
    resuming = nil
    stream?.stop()
    stream = nil
  }

  func reconnect() { stream?.reconnect() }

  func perform(_ what: String, _ action: @escaping (VisorClient) async throws -> Void) {
    guard let client, let app else { return }

    Task { await app.attempt(what, on: client, action) }
  }

  // oxlint-disable-next-line visor/comments
  // A refused stream stays, so a wake asks again. An ended session is the app's to renew, which a cold
  // launch from a link meets before the dashboard has, and the chat then opens on the renewed client.
  private func refused(_ error: VisorError) {
    guard error.signedOut, instance == nil, let app, let refusedOn = client else {
      app?.failure = error.message

      return
    }

    resuming?.cancel()
    resuming = Task { [weak self] in
      await app.sessionEnded()

      guard let self, !Task.isCancelled, !app.signedOut else { return }

      guard refusedOn.reopens(on: app.client) else {
        app.failure = error.message

        return
      }

      stream = nil
      await start(app)
    }
  }

  private func receive(_ outcome: ConversationTranscript.Outcome) {
    switch outcome {
    case .updated(let update):
      apply(update)
    case .restart:
      stream?.restart()
    case .unreadable(let summary):
      stop()
      app?.failure = "This version of the app can't read this conversation (\(summary))."
    }
  }

  private func apply(_ update: ConversationTranscript.Update) {
    if let next = update.snapshot { snapshot = next }

    if partial != update.partial { partial = update.partial }

    let nextHasPartial = !update.partial.isEmpty

    if hasPartial != nextHasPartial { hasPartial = nextHasPartial }

    if let next = update.replies { replies = next }

    if let next = update.items { items = next }

    if let next = update.voiceRoles { voiceRoles = next }

    if let reply = update.newVoiceReply { newVoiceReply = reply }

    if let next = update.snapshot { markSeen(next.ticket) }
  }

  func typing(_ reply: LiveReply) -> ReplyTyping {
    if let typing = typings[reply.key] { return typing }

    let typing = ReplyTyping(fresh: reply.fresh)

    typings[reply.key] = typing

    return typing
  }

  var hasEarlier: Bool { moreEarlier ?? (snapshot?.earlier == true) }

  func loadEarlier() {
    guard let client, !loadingEarlier else { return }

    earlierPages += 1
    loadingEarlier = true

    let pages = earlierPages

    Task {
      defer { loadingEarlier = false }

      await transcript.keepSlidMessages(true)

      var read: (messages: [Message], more: Bool)?

      await app?.attempt("Couldn't show earlier messages", on: client) { [key] in
        read = try await $0.earlierMessages(key, pages: pages)
      }

      guard let page = read else {
        earlierPages -= 1
        await transcript.keepSlidMessages(earlierPages > 0)

        return
      }

      moreEarlier = page.more

      if let update = await transcript.showEarlier(page.messages) { apply(update) }
    }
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

  func send(
    _ text: String, images: [ImageAttachment] = [], files: [UploadedFile] = [], typed: Bool = false,
    sent: @escaping (_ delivered: Bool) -> Void = { _ in }
  ) {
    let content = UploadedFile.withFiles(text, files)

    sendRevision += 1

    guard let client, let app else { return }

    Task {
      let done: Void? = await app.attempt("Couldn't send", on: client) { [key] in
        try await $0.sendMessage(content, images: images.isEmpty ? nil : images, readMentions: typed, to: key)
      }

      sent(done != nil)
    }
  }

  func answer(_ text: String, to id: String) {
    sendAnswer(id: id, what: "Couldn't send") { [key] in try await $0.sendMessage(text, to: key) }
  }

  func dismissReplies(_ id: String) {
    sendAnswer(id: id, what: "Couldn't dismiss") { [key] in try await $0.dismissReplies(id, in: key) }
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

  func setRuntime(_ runtime: WorkspaceRuntime) {
    perform("Couldn't change the runtime") { [key] in
      try await $0.setWorkspaceRuntime(runtime, of: key)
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
}
