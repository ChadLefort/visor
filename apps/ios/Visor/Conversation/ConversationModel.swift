import Foundation
import Observation
import VisorKit

/// One open conversation: its stream rebuilt from snapshot and patches, the transcript as the
/// screen shows it, and what the owner can do in it.
@Observable
final class ConversationModel {
  let key: String
  /// The linked instance the conversation lives on, or nil for the Visor this phone signed in to.
  let instance: LinkMember?
  /// Who the conversation's reads and writes go to: this Visor, or a session on the linked one.
  private(set) var client: VisorClient?
  /// Why a linked instance couldn't be opened, shown in place of the transcript.
  private(set) var unreachable: String?
  private(set) var snapshot: ConversationSnapshot?
  /// The transcript, folded into tool batches. A reply growing word by word doesn't rebuild it.
  private(set) var items: [TimelineItem] = []
  private(set) var status: StreamStatus = .connecting
  /// Messages older than the snapshot's, read a page at a time with Show earlier.
  private(set) var earlier: [Message] = []
  private(set) var moreEarlier: Bool?
  private(set) var loadingEarlier = false
  /// The item that was first before the last page of earlier messages, to keep in place on screen.
  private(set) var earlierAnchor: String?
  @ObservationIgnored private var earlierPages = 0
  // Once earlier pages show, messages that slide out of the snapshot's window stay on screen, as on the web.
  @ObservationIgnored private var slid: [Message] = []
  @ObservationIgnored private var lastShown: [Message] = []

  /// Which replies type as they arrive: the one streaming and those stored since the screen opened.
  private(set) var replies: LiveReplies?
  @ObservationIgnored private var typings: [String: ReplyTyping] = [:]

  @ObservationIgnored private var feed = ConversationFeed()
  @ObservationIgnored private var stream: LiveStream?
  @ObservationIgnored private var shape: [String] = []
  @ObservationIgnored private weak var app: AppModel?
  /// The finished reply last marked read, so each is posted once.
  @ObservationIgnored private var seenCompletion: String?

  init(key: String, instance: LinkMember? = nil) {
    self.key = key
    self.instance = instance
  }

  var ticket: Ticket? { snapshot?.ticket }
  var agent: AgentStatus? { snapshot?.agent }
  var working: Bool { snapshot.map { $0.responding || $0.ticket.status == .running } ?? false }
  /// The agent's open question, which takes the composer's place until the owner answers it.
  var question: Question? { Message.openQuestion(snapshot?.messages ?? []) }
  /// The replies the agent offered, which wait while it works or asks.
  var suggestedReplies: SuggestedReplies? {
    working || question != nil ? nil : Message.suggestedReplies(snapshot?.messages ?? [])
  }
  /// The question or offer whose answer is on its way, so a second tap can't send twice.
  private(set) var answering: String?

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

  /// Retries the stream now, as for Try now or when the network comes back.
  func reconnect() { stream?.reconnect() }

  /// Runs a write against the conversation's own Visor, showing what went wrong instead of throwing.
  func perform(_ what: String, _ action: @escaping (VisorClient) async throws -> Void) {
    guard let client, let app else { return }

    Task { await app.attempt(what) { _ in try await action(client) } }
  }

  private func refused(_ error: VisorError) {
    stop()
    app?.failure = error.message
  }

  private func receive(_ event: ServerSentEvent) {
    switch feed.receive(event) {
    case .updated:
      guard let next = feed.snapshot else { return }

      snapshot = next
      follow(next)
      rebuildIfChanged(next)
      markSeen(next.ticket)
    case .restart:
      stream?.restart()
    case .unreadable(let summary):
      stop()
      app?.failure = "This version of the app can't read this conversation (\(summary))."
    case .ignored:
      break
    }
  }

  // Set only when a reply starts or is stored, not on every word of one.
  private func follow(_ snapshot: ConversationSnapshot) {
    let next =
      replies?.following(snapshot.messages, partial: snapshot.partial)
      ?? LiveReplies(opening: snapshot.messages, partial: snapshot.partial)

    if next != replies { replies = next }
  }

  /// The typing of a reply that arrived while the screen was open, which carries on from its
  /// streaming text into the stored message.
  func typing(_ reply: LiveReply) -> ReplyTyping {
    if let typing = typings[reply.key] { return typing }

    let typing = ReplyTyping(fresh: reply.fresh)

    typings[reply.key] = typing

    return typing
  }

  // Rebuilt only when the messages or running tools change, not on every word of a reply.
  private func rebuildIfChanged(_ snapshot: ConversationSnapshot) {
    let next =
      [
        String(snapshot.messages.count), snapshot.messages.last?.id ?? "",
        snapshot.messages.last?.text.count.description ?? "",
      ]
      + snapshot.tools.map { "\($0.id):\($0.output.count)" }

    guard next != shape else { return }

    shape = next
    rebuildItems(snapshot)
  }

  private func rebuildItems(_ snapshot: ConversationSnapshot) {
    let shown = Set(snapshot.messages.map(\.id))

    if earlierPages > 0 { slid += lastShown.filter { !shown.contains($0.id) } }

    lastShown = snapshot.messages

    var seen = Set<String>()
    let messages = (earlier + slid + snapshot.messages).filter { seen.insert($0.id).inserted }

    items = Timeline.items(messages, tools: snapshot.tools)
  }

  /// Whether older messages wait to be read.
  var hasEarlier: Bool { moreEarlier ?? (snapshot?.earlier == true) }

  /// Reads one more page of older messages, as the web's Show earlier does.
  func loadEarlier() {
    guard let client, !loadingEarlier else { return }

    nonisolated struct Page: Decodable {
      let messages: [Message]
      let earlier: Bool?
    }

    earlierPages += 1
    loadingEarlier = true

    let path = VisorClient.conversationPath(key, "earlier") + "?pages=\(earlierPages)"

    Task {
      defer { loadingEarlier = false }

      var read: Page?

      await app?.attempt("Couldn't show earlier messages") { _ in read = try await client.get(path, as: Page.self) }

      guard let page = read else {
        earlierPages -= 1

        return
      }

      let anchor = items.first?.id

      earlier = page.messages
      moreEarlier = page.earlier == true

      if let snapshot { rebuildItems(snapshot) }

      earlierAnchor = anchor
    }
  }

  // The owner has read the finished reply once it's on screen, as the web marks it. A snapshot's
  // ticket doesn't say whether it's unread (only the dashboard's does), and the server keeps the last
  // reply marked, so marking a read one again changes nothing. It happens on its own, so a failure
  // isn't the owner's to hear about; the next update marks it again.
  private func markSeen(_ ticket: Ticket) {
    guard let completion = ticket.completion?.id, completion != seenCompletion, let client else { return }

    seenCompletion = completion
    Task { [weak self] in
      do {
        try await client.send("/api/conversations/seen", ["key": ticket.key, "completion": completion])
      } catch {
        self?.seenCompletion = nil
      }
    }
  }

  // MARK: Actions

  func send(_ text: String, images: [ImageAttachment] = [], files: [UploadedFile] = []) {
    let content = UploadedFile.withFiles(text, files)
    let body = OutgoingMessage(content: content, images: images.isEmpty ? nil : images, requestId: UUID().uuidString)

    perform("Couldn't send") { [key] in try await $0.send(VisorClient.conversationPath(key, "messages"), body) }
  }

  /// Answers the open question or picks a suggested reply, which come back only if it fails to send.
  func answer(_ text: String, to id: String) {
    guard answering != id, let client, let app else { return }

    let body = OutgoingMessage(content: text, images: nil, requestId: UUID().uuidString)

    answering = id

    Task {
      let sent: Void? = await app.attempt("Couldn't send") { [key] _ in
        try await client.send(VisorClient.conversationPath(key, "messages"), body)
      }

      if sent == nil && answering == id { answering = nil }
    }
  }

  func approve() { perform("Couldn't approve") { [key, app] in try await app?.approve(key, on: $0) } }
  func stopTurn() { perform("Couldn't stop") { [key] in try await $0.send(VisorClient.conversationPath(key, "stop")) } }

  func setMode(_ mode: WorkflowMode) {
    perform("Couldn't change the mode") { [key] in
      try await $0.send(VisorClient.conversationPath(key, "mode"), ["mode": mode.rawValue])
    }
  }

  func choose(model: ModelOption? = nil, thinking: ThinkingLevel? = nil, fast: Bool? = nil) {
    guard let agent else { return }

    let model = model ?? agent.model
    let body = model.settings(
      thinking: thinking ?? agent.thinkingLevel, fast: fast ?? (model.fast == true ? agent.fast : nil))

    perform("Couldn't change the model") { [key] in
      try await $0.send(VisorClient.conversationPath(key, "settings"), body)
    }
  }

  func compact(_ instructions: String) {
    perform("Couldn't compact") { [key] in
      try await $0.send(
        VisorClient.conversationPath(key, "compact"), instructions.isEmpty ? [:] : ["instructions": instructions])
    }
  }

  /// Sends a queued message to the agent now instead of after its turn.
  func sendNow(_ pending: PendingMessage) {
    perform("Couldn't send it now") { [key] in
      try await $0.send(VisorClient.conversationPath(key, "send-now"), ["id": pending.id])
    }
  }

  nonisolated struct Restored: Decodable {
    let content: String
    let images: [ImageAttachment]
  }

  /// Takes back a message the agent hasn't read yet, handing its text and images back to the composer.
  func withdraw(_ pending: PendingMessage, restore: @escaping (Restored) -> Void) {
    perform("Couldn't take it back") { [key] client in
      let restored: Restored = try await client.post(VisorClient.conversationPath(key, "withdraw"), ["id": pending.id])

      restore(restored)
    }
  }

  func addTodo(_ subject: String) {
    perform("Couldn't add the todo") { [key] in
      try await $0.send(VisorClient.conversationPath(key, "todos"), ["subject": subject])
    }
  }

  /// Runs a command in the conversation's folder, which the agent sees with its output.
  func runShell(_ command: String) {
    guard !command.isEmpty else { return }

    let body = ShellInput(command: command, shared: true, requestId: UUID().uuidString.lowercased())

    perform("Couldn't run the command") { [key] in try await $0.send(VisorClient.conversationPath(key, "shell"), body) }
  }

  func messageAgent(_ id: String, _ text: String) {
    let body = ["content": text, "requestId": UUID().uuidString]

    perform("Couldn't message the agent") { [key] in
      try await $0.send(VisorClient.conversationPath(key, "agents/\(id)/messages"), body)
    }
  }
}

nonisolated struct OutgoingMessage: Encodable {
  let content: String
  let images: [ImageAttachment]?
  let requestId: String
}

nonisolated struct ShellInput: Encodable {
  let command: String
  let shared: Bool
  let requestId: String
}
