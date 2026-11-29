import Foundation
import Observation
import VisorKit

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
  /// How many pages of earlier messages have landed above the reader, which the transcript counts
  /// to keep its place as each one does.
  private(set) var earlierPages = 0
  private(set) var selectedSessionId: String?
  /// The subagent of the session the chat asks for, or nil for the session's own transcript.
  private(set) var selectedAgentId: String?
  private var history = TerminalChatHistory()

  @ObservationIgnored private var stream: LiveStream?
  @ObservationIgnored private var connection = 0
  @ObservationIgnored private var target: (client: VisorClient, session: String, block: String)?

  var snapshot: TerminalChatSnapshot? {
    guard let serverSnapshot else { return nil }

    return pendingModel.map { serverSnapshot.withModel($0) } ?? serverSnapshot
  }

  var connecting: Bool { serverSnapshot == nil && error == nil && status == .connecting }
  var canLoadEarlier: Bool { history.canLoadEarlier }

  func start(client: VisorClient, session: String, block: String) {
    let changed = target?.session != session || target?.block != block || target?.client.server != client.server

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
    } else if stream != nil {
      return
    }

    target = (client, session, block)
    connect()
  }

  func stop() {
    stream?.stop()
    stream = nil
    loadingEarlier = false
  }

  func reconnect() {
    error = nil

    if let stream {
      stream.reconnect()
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

  /// Shows a subagent of the session, or the session's own transcript with nil.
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

  /// Updates the displayed model chip immediately while `/model` takes effect in the terminal.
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

  /// Answers the prompt the chat shows; false when the pane has since moved on from it.
  func respond(_ action: RexRespondAction) async throws -> Bool {
    guard let target, let promptId = serverSnapshot?.promptId else { return false }

    return try await RexConnection.respond(
      target.client, session: target.session, block: target.block, promptId: promptId, action: action
    ).ok
  }

  private func connect(keepStatus: Bool = false) {
    stream?.stop()
    stream = nil
    // What the replaced stream already sent is still on its way here, and would land as this one's.
    connection += 1

    guard let target else { return }

    error = nil
    if !keepStatus { status = .connecting }

    let current = connection
    let next = RexConnection.chatStream(
      target.client, session: target.session, block: target.block, sessionId: selectedSessionId,
      agentId: selectedAgentId, limit: history.limit)

    next.start(
      status: { [weak self] status in
        await MainActor.run {
          guard let self, self.connection == current else { return }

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
        guard let snapshot = RexConnection.chatSnapshot(from: event) else { return }

        await MainActor.run {
          guard let self, self.connection == current else { return }

          self.apply(snapshot)
        }
      })
    stream = next
  }

  private func refused(_ problem: VisorError) {
    stop()
    error = problem.message
  }

  private func apply(_ next: TerminalChatSnapshot) {
    let sessionChanged = serverSnapshot?.sessionId != next.sessionId || serverSnapshot?.agentId != next.agentId

    history.receive(next)

    let nextItems = Timeline.items(history.messages, tools: next.tools)

    if sessionChanged || (pendingModel != nil && next.model != pendingModelFrom) {
      pendingModel = nil
      pendingModelFrom = nil
    }

    serverSnapshot = next
    if history.addedEarlier && nextItems.first?.id != items.first?.id { earlierPages += 1 }
    if nextItems != items { items = nextItems }
    error = next.error
    loadingEarlier = false
  }
}
