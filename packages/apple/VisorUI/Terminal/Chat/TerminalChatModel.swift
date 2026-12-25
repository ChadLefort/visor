import Foundation
import Observation
import Synchronization
import VisorKit

private nonisolated struct PreparedSnapshot: Sendable {
  let snapshot: TerminalChatSnapshot
  let history: TerminalChatHistory
  let items: [TimelineItem]
  let itemsChanged: Bool
  let prepended: Bool
}

private nonisolated final class StreamTimeline: Sendable {
  private let state: Mutex<(history: TerminalChatHistory, items: [TimelineItem])>

  init(history: TerminalChatHistory, items: [TimelineItem]) {
    state = Mutex((history, items))
  }

  func prepare(_ snapshot: TerminalChatSnapshot) -> PreparedSnapshot {
    state.withLock { current in
      let previousFirst = current.items.first?.id

      current.history.receive(snapshot)

      let nextItems = Timeline.items(current.history.messages, tools: snapshot.tools)
      let itemsChanged = nextItems != current.items
      let prepended = current.history.addedEarlier && nextItems.first?.id != previousFirst

      if itemsChanged { current.items = nextItems }

      return PreparedSnapshot(
        snapshot: snapshot, history: current.history, items: nextItems, itemsChanged: itemsChanged, prepended: prepended
      )
    }
  }
}

@MainActor
@Observable
final class TerminalChatModel {
  private var serverSnapshot: TerminalChatSnapshot?
  private var pendingModel: String?
  @ObservationIgnored private var pendingModelFrom: String?
  private(set) var items: [TimelineItem] = []
  private(set) var error: String?
  private(set) var status: StreamStatus = .connecting
  private(set) var loadingEarlier = false
  private(set) var earlierPages = 0
  private(set) var selectedSessionId: String?
  private(set) var selectedAgentId: String?
  private(set) var answeringQuestion: String?
  private var history = TerminalChatHistory()

  @ObservationIgnored private var stream: LiveStream?
  @ObservationIgnored private var replacing: LiveStream?
  @ObservationIgnored private var connection = 0
  @ObservationIgnored private var target: (client: VisorClient, source: TerminalChatSource)?

  var snapshot: TerminalChatSnapshot? {
    guard let serverSnapshot else { return nil }

    return pendingModel.map { serverSnapshot.withModel($0) } ?? serverSnapshot
  }

  var connecting: Bool { serverSnapshot == nil && error == nil && status == .connecting }
  var canLoadEarlier: Bool { history.canLoadEarlier }

  func start(client: VisorClient, source: TerminalChatSource) {
    let changed = target?.source != source || target?.client.server != client.server

    if changed {
      serverSnapshot = nil
      pendingModel = nil
      pendingModelFrom = nil
      items = []
      error = nil
      history = TerminalChatHistory()
      loadingEarlier = false
      selectedSessionId = nil
      selectedAgentId = nil
      answeringQuestion = nil
    } else if stream != nil {
      return
    }

    target = (client, source)
    connect()
  }

  func stop() {
    dropReplacing()
    stream?.stop()
    stream = nil
    loadingEarlier = false
  }

  private func dropReplacing() {
    replacing?.stop()
    replacing = nil
  }

  func reconnect() { again { $0.reconnect() } }

  func wake() { again { $0.wake() } }

  private func again(_ retry: (LiveStream) -> Void) {
    error = nil

    if let stream {
      retry(stream)
    } else {
      connect()
    }
  }

  func loadEarlier() {
    guard !loadingEarlier, history.askEarlier() else { return }

    loadingEarlier = true
    connect(keepStatus: true)
  }

  func selectSession(_ sessionId: String?) {
    guard selectedSessionId != sessionId else { return }

    selectedSessionId = sessionId
    selectedAgentId = nil
    startOver()
  }

  func selectAgent(_ agentId: String?) {
    guard selectedAgentId != agentId else { return }

    selectedAgentId = agentId
    startOver()
  }

  private func startOver() {
    pendingModel = nil
    pendingModelFrom = nil
    history = TerminalChatHistory()
    loadingEarlier = false
    connect(keepStatus: true)
  }

  func noteModelSwitch(_ modelId: String) {
    let trimmed = modelId.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !trimmed.isEmpty else { return }

    if trimmed == serverSnapshot?.model {
      pendingModel = nil
      pendingModelFrom = nil
    } else {
      pendingModelFrom = serverSnapshot?.model
      pendingModel = trimmed
    }
  }

  func interrupt(session: TerminalSession) {
    let key = (snapshot?.interrupt ?? .escape).key

    Task { await session.send(steps: [.key(key)]) }
  }

  func respond(_ action: RexRespondAction) async throws -> Bool {
    guard let target, case .rex(let session, let block) = target.source, let promptId = serverSnapshot?.promptId
    else { return false }

    return try await RexConnection.respond(
      target.client, session: session, block: block, promptId: promptId, action: action
    ).ok
  }

  func answer(_ question: TerminalChatQuestion, _ answers: [TerminalChatQuestionAnswer], in session: TerminalSession) {
    let steps = question.encodeAnswers(answers)

    guard !steps.isEmpty, answeringQuestion != question.id else { return }

    answeringQuestion = question.id

    // Held after sending until the agent moves on, so a second tap can't answer twice.
    Task {
      let sent = await session.send(steps: steps)

      if !sent, answeringQuestion == question.id { answeringQuestion = nil }
    }
  }

  private func connect(keepStatus: Bool = false) {
    if keepStatus {
      let held = replacing ?? stream

      if stream !== held { stream?.stop() }

      replacing = held
    } else {
      dropReplacing()
      stream?.stop()
    }

    stream = nil
    // What the replaced stream already sent is still on its way here, and would land as this one's.
    connection += 1

    guard let target else {
      dropReplacing()
      return
    }

    error = nil
    if !keepStatus { status = .connecting }

    let current = connection
    let timeline = StreamTimeline(history: history, items: items)
    let next = target.source.chatStream(
      target.client, sessionId: selectedSessionId, agentId: selectedAgentId, limit: history.limit)

    next.start(
      status: { [weak self] status in
        await MainActor.run {
          guard let self, self.connection == current else { return }

          if status == .connected { self.dropReplacing() }

          // Avoid flashing the connection banner while silently re-opening SSE for pagination.
          if self.loadingEarlier && status == .connecting { return }

          self.status = status
        }
      },
      refused: { [weak self] problem in
        await MainActor.run {
          guard let self, self.connection == current else { return }

          self.refused(problem)
        }
      },
      handle: { [weak self] event in
        guard let snapshot = TerminalChatSnapshot(event) else { return }

        let prepared = timeline.prepare(snapshot)

        await MainActor.run {
          guard let self, self.connection == current else { return }

          self.apply(prepared)
        }
      })
    stream = next
  }

  private func refused(_ problem: VisorError) {
    stop()
    error = problem.message
  }

  private func apply(_ prepared: PreparedSnapshot) {
    let next = prepared.snapshot
    let sessionChanged = serverSnapshot?.sessionId != next.sessionId || serverSnapshot?.agentId != next.agentId

    history = prepared.history

    if sessionChanged || (pendingModel != nil && next.model != pendingModelFrom) {
      pendingModel = nil
      pendingModelFrom = nil
    }

    // oxlint-disable-next-line visor/comments -- Claude Code's /clear starts another session
    // The agent has moved on from the session picked here, as `/clear` does.
    if let picked = selectedSessionId, picked != next.sessionId { selectedSessionId = nil }

    serverSnapshot = next
    if prepared.prepended { earlierPages += 1 }
    if prepared.itemsChanged { items = prepared.items }
    error = next.error
    loadingEarlier = false
  }
}
