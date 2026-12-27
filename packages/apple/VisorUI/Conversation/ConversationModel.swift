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
  private(set) var link: LinkView?
  private(set) var unreachable: String?
  private(set) var snapshot: ConversationSnapshot?
  private(set) var partial = ""
  private(set) var hasPartial = false
  private(set) var sendRevision = 0
  private(set) var items: [TimelineItem] = []
  private(set) var status: StreamStatus = .connecting
  private(set) var hasEarlier = false
  private(set) var loadingEarlier = false
  #if os(macOS)
    private(set) var earlierFailed = false
    private(set) var itemsRevision = 0
    private(set) var outlineMarks: [OutlineMark] = []
    private(set) var outlineMarkIDs: Set<String> = []
    @ObservationIgnored private var outlined: ConversationOutline.Source?
  #endif
  private(set) var ticket: Ticket?
  var vm = ChatVm()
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
  private(set) var tools: [LiveTool] = []
  private(set) var shells: [String: Message.ShellCommand] = [:]
  private(set) var activity: ResponseActivity?
  private(set) var working = false
  private(set) var isThinking = false
  private(set) var awaitsReply = false
  private(set) var loaded = false
  private(set) var latestClaudeArtifacts: [String: ClaudeArtifact] = [:]
  private(set) var handOffs: [HandOff] = []
  private(set) var stages: [TicketStage] = []
  private(set) var liveStoredReplyIDs: Set<String> = []
  private(set) var voiceRoleIDs: Set<String> = []
  @ObservationIgnored private var waiting: ConversationTranscript.Update?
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
  @ObservationIgnored private(set) weak var app: AppModel?

  init(key: String, instance: LinkMember? = nil) {
    self.key = key
    self.instance = instance
  }

  private(set) var answering: String?
  var quote: String?
  var drafted: String?

  var isShown: Bool { screens > 0 }

  @ObservationIgnored var inView = true {
    didSet { if let ticket { markSeen(ticket) } }
  }

  /// The dashboard already has this chat's ticket, so the title and stages are there while its messages load.
  func learn(from app: AppModel) {
    guard instance == nil, let known = app.conversation(key) else { return }

    if client == nil { client = app.client }

    if !loaded {
      show(known, in: \.ticket)
      show(known.status == .running, in: \.working)
    }

    if starting != nil {
      stop()
      status = .connecting
    }

    let had = vm.state

    vm.state = known.vmState

    if had != nil, vm.state == nil {
      vm.stopped = false
      reconnect()
    }
  }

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
    show(left.before != nil, in: \.hasEarlier)
    #if os(macOS)
      earlierFailed = false
    #endif
    typings = [:]
    liveStoredReplyIDs = []
    replies = LiveReplies(opening: left.messages, partial: partial)
  }

  func start(_ app: AppModel, typeSize: DynamicTypeSize) async {
    self.app = app

    guard stream == nil, starting == nil, !Task.isCancelled else { return }

    if let instance {
      do {
        let linked = try await app.linkedClient(instance)

        client = linked
        unreachable = nil
        Task { link = (try? await linked.link()) ?? link }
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

    if inView { app.seen.open(key, in: app.queries(for: client)) }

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

  func wake() { stream?.wake() }

  private func controlChanged() { app?.queries.invalidate(BrowserExtensionService.tabs(of: key).key) }

  func perform(_ what: String, _ action: @escaping (VisorClient) async throws -> Void) {
    guard let client, let app else { return }

    Task { await attempt(what, on: client, in: app, action) }
  }

  // oxlint-disable-next-line visor/comments
  // A refused stream stays, so a wake asks again. An ended session is the app's to renew, which a cold
  // launch from a link meets before the dashboard has, and the chat then opens on the renewed client.
  private func refused(_ error: VisorError, typeSize: DynamicTypeSize) {
    if error.vmStopped {
      vm.stopped = true
      status = .connecting

      return
    }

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

    if let next = update.tools { show(next, in: \.tools) }

    if let next = update.shells { show(next, in: \.shells) }

    if partial != update.partial { partial = update.partial }

    show(update.hasEarlier, in: \.hasEarlier)

    let nextHasPartial = !update.partial.isEmpty

    if hasPartial != nextHasPartial { hasPartial = nextHasPartial }

    if let next = update.replies {
      replies = next

      for (key, typing) in typings where key != next.newest { typing.finish() }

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
    show(next.handOffs ?? [], in: \.handOffs)
    show(next.partialThinking, in: \.partialThinking)
    show(next.tools, in: \.tools)
    show(next.shells ?? [:], in: \.shells)
    show(next.partialThinking != nil, in: \.isThinking)
    show(next.responseActivity, in: \.activity)
    show(next.responseActivity != nil && next.tools.isEmpty, in: \.awaitsReply)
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

  /// `call` with what it has printed so far, which the transcript's items leave out.
  func current(_ call: ToolCall) -> ToolCall {
    guard let live = call.live else { return call }

    return tools.first { $0.id == live.id }.map(call.with(live:)) ?? call
  }

  func typing(_ reply: LiveReply) -> ReplyTyping {
    if let typing = typings[reply.key] { return typing }

    let typing = ReplyTyping(fresh: reply.fresh)

    if reply.key != replies?.newest { typing.finish() }

    typings[reply.key] = typing

    return typing
  }

  #if os(macOS)
    var canLoadEarlier: Bool { hasEarlier && !loadingEarlier && !earlierFailed }
  #endif

  func loadEarlier() {
    guard let client, !loadingEarlier, hasEarlier else { return }

    loadingEarlier = true
    #if os(macOS)
      if earlierFailed { earlierFailed = false }
    #endif

    readingEarlier = Task {
      defer { loadingEarlier = false }

      guard let before = await transcript.nextEarlier() else { return }

      var read: EarlierMessages?

      await app?.attempt("Couldn't show earlier messages", on: client) { [key, app] in
        read = try await app?.queries(for: $0).fetch(ChatsService.earlier(key, before: before))
      }

      guard !Task.isCancelled else { return }

      guard let page = read else {
        #if os(macOS)
          earlierFailed = true
        #endif

        return
      }

      if let update = await transcript.showEarlier(page, before: before) { apply(update) }
    }
  }

  // Matches web useConversationSeen: the server owns seen state (and older servers omit unseenCompletion on snapshots).
  private func markSeen(_ ticket: Ticket) {
    guard inView, let completion = ticket.completion?.id, let client, let app else { return }

    app.seen.read(ticket.key, completion: completion, in: app.queries(for: client))
  }
}

extension ConversationModel {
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
      let done: Void? = await attempt("Couldn't send", on: client, in: app) { [key] in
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
      let sent: Void? = await attempt(what, on: client, in: app, action)

      if sent == nil && answering == id { answering = nil }
    }
  }

  func approve() {
    guard let stage = ticket?.stage else { return }

    perform("Couldn't approve") { [key, app] in try await app?.approve(key, stage: stage, on: $0) }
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
      let sent: Void? = await attempt("Couldn't run the command", on: client, in: app) { [key] in
        try await $0.runShell(command, shared: shared, requestId: requestId, in: key)
      }

      done(sent != nil)
    }
  }
}
