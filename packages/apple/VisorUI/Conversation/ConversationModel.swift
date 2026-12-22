import Foundation
import Observation
import SwiftUI
import VisorKit

@Observable
final class ConversationModel {
  private nonisolated static let firstScreen = 16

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
  private var moreEarlier: Bool?
  private var startsEarlier = false
  private(set) var loadingEarlier = false
  #if os(macOS)
    private(set) var earlierFailed = false
    private(set) var itemsRevision = 0
    private(set) var outlineMarks: [OutlineMark] = []
    private(set) var outlineMarkIDs: Set<String> = []
    @ObservationIgnored private var outlined: ConversationOutline.Source?
  #endif
  private(set) var ticket: Ticket?
  private(set) var agent: AgentStatus?
  private(set) var agents: [StageAgent] = []
  private(set) var todos: [ConversationTodo] = []
  private(set) var messages: [Message] = []
  private(set) var pending: [PendingMessage] = []
  private(set) var question: Question?
  private(set) var suggestedReplies: SuggestedReplies?
  private(set) var permission: PermissionRequest?
  private(set) var split: Split?
  private(set) var council: Council?
  private(set) var usage: SessionUsage?
  private(set) var artifacts: [ArtifactSummary] = []
  private(set) var claudeArtifacts: [ClaudeArtifact] = []
  private(set) var runningShell: Message.ShellCommand?
  private(set) var partialThinking: String?
  private(set) var activity: ResponseActivity?
  private(set) var working = false
  private(set) var isThinking = false
  private(set) var awaitsReply = false
  private(set) var loaded = false
  private(set) var latestClaudeArtifacts: [String: ClaudeArtifact] = [:]
  private(set) var stages: [TicketStage] = []
  private(set) var liveStoredReplyIDs: Set<String> = []
  private(set) var voiceRoleIDs: Set<String> = []
  @ObservationIgnored private var waiting: ConversationTranscript.Update?
  @ObservationIgnored private var earlierPages = 0
  @ObservationIgnored private var readingEarlier: Task<Void, Never>?
  @ObservationIgnored private var screens = 0
  @ObservationIgnored private var revisited = false

  private(set) var replies: LiveReplies?
  private(set) var voiceRoles = VoiceRoles.none
  private(set) var newVoiceReply: String?
  @ObservationIgnored private var typings: [String: ReplyTyping] = [:]

  @ObservationIgnored private let transcript = ConversationTranscript()
  @ObservationIgnored private var stream: LiveStream?
  @ObservationIgnored private var resuming: Task<Void, Never>?
  @ObservationIgnored private weak var app: AppModel?

  init(key: String, instance: LinkMember? = nil) {
    self.key = key
    self.instance = instance
  }

  var helpers: [StageAgent] { agents.filter { $0.council == nil } }
  private(set) var answering: String?
  var quote: String?
  var drafted: String?

  var isShown: Bool { screens > 0 }

  func appear(anew: Bool) {
    if anew, !isShown, let snapshot { revisit(snapshot) }

    screens += 1
  }

  func disappear() {
    screens -= 1

    if !isShown { stop() }
  }

  private func revisit(_ left: ConversationSnapshot) {
    revisited = true
    status = .connecting
    unreachable = nil
    answering = nil
    drafted = nil
    newVoiceReply = nil
    readingEarlier?.cancel()
    earlierPages = 0
    moreEarlier = nil
    #if os(macOS)
      earlierFailed = false
    #endif
    typings = [:]
    liveStoredReplyIDs = []
    replies = LiveReplies(opening: left.messages, partial: partial)
  }

  func start(_ app: AppModel, typeSize: DynamicTypeSize) async {
    guard stream == nil, !Task.isCancelled else { return }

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

    let transcript = transcript

    if revisited {
      revisited = false
      await transcript.revisit()
    }

    guard let client, stream == nil, !Task.isCancelled else { return }

    app.seen.open(key, in: app.queries(for: client))

    let stream = client.conversationStream(key)
    let style = MarkdownStyle.current(size: typeSize)
    let bright = MarkdownStyle.current(size: typeSize, bright: true)

    stream.start(
      onOpen: { await transcript.reset() },
      status: { [weak self] status in await MainActor.run { self?.status = status } },
      refused: { [weak self] error in await MainActor.run { self?.refused(error, typeSize: typeSize) } },
      handle: { [weak self] event in
        if BrowserExtensionService.changesTabs(event) { return await MainActor.run { self?.controlChanged() } }

        guard let outcome = await transcript.receive(event) else { return }

        if case .updated(let update) = outcome, let items = update.items {
          await MarkdownRead.warm(items.suffix(Self.firstScreen), style: style, bright: bright)
        }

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

  private func controlChanged() { app?.queries.invalidate(BrowserExtensionService.tabs(of: key).key) }

  func perform(_ what: String, _ action: @escaping (VisorClient) async throws -> Void) {
    guard let client, let app else { return }

    Task { await app.attempt(what, on: client, action) }
  }

  // oxlint-disable-next-line visor/comments
  // A refused stream stays, so a wake asks again. An ended session is the app's to renew, which a cold
  // launch from a link meets before the dashboard has, and the chat then opens on the renewed client.
  private func refused(_ error: VisorError, typeSize: DynamicTypeSize) {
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
      await start(app, typeSize: typeSize)
    }
  }

  private func receive(_ outcome: ConversationTranscript.Outcome) {
    guard case .updated(let update) = outcome else {
      flush()
      handle(outcome)

      return
    }

    let first = waiting == nil

    waiting = waiting.map(update.merging(over:)) ?? update

    // oxlint-disable-next-line visor/comments -- a stream's events arrive as separate main-actor hops, often several a frame
    // Applied on the main queue's next turn, so a burst of events redraws once.
    if first { DispatchQueue.main.async { [weak self] in MainActor.assumeIsolated { self?.flush() } } }
  }

  private func flush() {
    guard let update = waiting else { return }

    waiting = nil
    apply(update)
  }

  private func handle(_ outcome: ConversationTranscript.Outcome) {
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
    if let next = update.snapshot {
      snapshot = next
      read(next)

      let nextStages = next.ticket.stages

      if stages != nextStages {
        stages = nextStages
        #if os(macOS)
          refreshOutline(items: update.items ?? items, stages: nextStages)
        #endif
      }
    }

    if partial != update.partial { partial = update.partial }

    let nextHasPartial = !update.partial.isEmpty

    if hasPartial != nextHasPartial { hasPartial = nextHasPartial }

    if let next = update.replies {
      replies = next
      let nextStored = Set(next.stored.keys)

      if liveStoredReplyIDs != nextStored { liveStoredReplyIDs = nextStored }
    }

    if let next = update.items {
      items = next
      #if os(macOS)
        itemsRevision += 1
        refreshOutline(items: next, stages: stages)
      #endif
    }

    if let next = update.voiceRoles {
      voiceRoles = next
      let nextVoice = Set(next.roles.keys)

      if voiceRoleIDs != nextVoice { voiceRoleIDs = nextVoice }
    }

    if let reply = update.newVoiceReply { newVoiceReply = reply }

    if let next = update.snapshot { markSeen(next.ticket) }
  }

  private func read(_ next: ConversationSnapshot) {
    if messages != next.messages {
      messages = next.messages
      show(Message.openQuestion(next.messages), in: \.question)
      show(next.messages.last { $0.shell?.running == true }?.shell, in: \.runningShell)
    }

    let working = next.responding || next.ticket.status == .running

    show(
      working || question != nil
        ? nil : Message.suggestedReplies(next.messages, dismissed: next.ticket.dismissedReplies),
      in: \.suggestedReplies)
    show(working, in: \.working)
    show(next.pending, in: \.pending)
    show(next.permission, in: \.permission)
    show(next.ticket, in: \.ticket)
    show(next.agent, in: \.agent)
    show(next.agents ?? [], in: \.agents)
    show(next.todos ?? [], in: \.todos)
    show(next.split, in: \.split)
    show(next.council, in: \.council)
    show(next.usage, in: \.usage)
    show(next.artifacts ?? [], in: \.artifacts)
    show(next.claudeArtifacts ?? [], in: \.claudeArtifacts)
    show(next.latestClaudeArtifacts, in: \.latestClaudeArtifacts)
    show(next.partialThinking, in: \.partialThinking)
    show(next.partialThinking != nil, in: \.isThinking)
    show(next.responseActivity, in: \.activity)
    show(next.responseActivity != nil && next.tools.isEmpty, in: \.awaitsReply)
    show(next.earlier == true, in: \.startsEarlier)
    show(true, in: \.loaded)
  }

  private func show<Value: Equatable>(
    _ next: Value, in shown: ReferenceWritableKeyPath<ConversationModel, Value>
  ) {
    if self[keyPath: shown] != next { self[keyPath: shown] = next }
  }

  #if os(macOS)
    private func refreshOutline(items: [TimelineItem], stages: [TicketStage]) {
      let source = ConversationOutline.Source(items, stages: stages)

      guard source != outlined else { return }

      outlined = source

      let next = ConversationOutline.marks(items, stages: stages)

      guard outlineMarks != next else { return }

      outlineMarks = next
      outlineMarkIDs = Set(next.map(\.id))
    }
  #endif

  func typing(_ reply: LiveReply) -> ReplyTyping {
    if let typing = typings[reply.key] { return typing }

    let typing = ReplyTyping(fresh: reply.fresh)

    typings[reply.key] = typing

    return typing
  }

  var hasEarlier: Bool {
    earlierPages < EarlierMessagesRules.shared.maxPages && (moreEarlier ?? startsEarlier)
  }

  #if os(macOS)
    var canLoadEarlier: Bool { hasEarlier && !loadingEarlier && !earlierFailed }
  #endif

  func loadEarlier() {
    guard let client, !loadingEarlier, hasEarlier else { return }

    earlierPages += 1
    loadingEarlier = true
    #if os(macOS)
      if earlierFailed { earlierFailed = false }
    #endif

    let pages = earlierPages

    readingEarlier = Task {
      defer { loadingEarlier = false }

      await transcript.keepSlidMessages(true)

      var read: (messages: [Message], more: Bool)?

      await app?.attempt("Couldn't show earlier messages", on: client) { [key, app] in
        read = try await app?.queries(for: $0).fetch(ChatsService.earlier(key, pages: pages))
      }

      guard !Task.isCancelled else { return }

      guard let page = read else {
        earlierPages -= 1
        #if os(macOS)
          earlierFailed = true
        #endif
        await transcript.keepSlidMessages(earlierPages > 0)

        return
      }

      moreEarlier = page.more

      if let update = await transcript.showEarlier(page.messages) { apply(update) }
    }
  }

  // Matches web useConversationSeen: the server owns seen state (and older servers omit unseenCompletion on snapshots).
  private func markSeen(_ ticket: Ticket) {
    guard let completion = ticket.completion?.id, let client, let app else { return }

    app.seen.read(ticket.key, completion: completion, in: app.queries(for: client))
  }

  // MARK: Actions

  func send(
    _ text: String, images: [ImageAttachment] = [], files: [UploadedFile] = [],
    fileMentions: [FileMention] = [], typed: Bool = false,
    sent: @escaping (_ delivered: Bool) -> Void = { _ in }
  ) {
    let content = UploadedFile.withFiles(text, files)

    sendRevision += 1

    guard let client, let app else {
      sent(false)

      return
    }

    Task {
      let done: Void? = await app.attempt("Couldn't send", on: client) { [key] in
        try await $0.sendMessage(
          content, images: images.isEmpty ? nil : images,
          fileMentions: fileMentions.isEmpty ? nil : fileMentions, readMentions: typed, to: key)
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

  func setRuntime(_ runtime: WorkspaceRuntime, vm: String? = nil) {
    perform("Couldn't change the runtime") { [key] in
      try await $0.setWorkspaceRuntime(runtime, vm: vm, of: key)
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

  func runShell(
    _ command: String, shared: Bool = true, requestId: String = UUID().uuidString.lowercased(),
    done: @escaping (_ started: Bool) -> Void = { _ in }
  ) {
    guard !command.isEmpty, let client, let app else {
      done(false)

      return
    }

    Task {
      let sent: Void? = await app.attempt("Couldn't run the command", on: client) { [key] in
        try await $0.runShell(command, shared: shared, requestId: requestId, in: key)
      }

      done(sent != nil)
    }
  }

  func stopShell(_ requestId: String) {
    perform("Couldn't stop the command") { [key] in try await $0.stopShell(requestId, in: key) }
  }
}
