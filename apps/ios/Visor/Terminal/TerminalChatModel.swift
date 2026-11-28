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
  private(set) var limit = TerminalChatLimits.server.default
  private(set) var loadingEarlier = false
  private(set) var earlierAnchor: String?
  private(set) var earlierRevision = 0
  private(set) var selectedSessionId: String?

  @ObservationIgnored private var pendingAnchorCandidates: [String] = []
  @ObservationIgnored private var stream: LiveStream?
  @ObservationIgnored private var target: (client: VisorClient, session: String, block: String)?

  var snapshot: TerminalChatSnapshot? {
    guard let serverSnapshot else { return nil }

    return pendingModel.map { serverSnapshot.withModel($0) } ?? serverSnapshot
  }

  var connecting: Bool { serverSnapshot == nil && error == nil && status == .connecting }
  var canLoadEarlier: Bool { serverSnapshot?.hasEarlier == true && limit < TerminalChatLimits.server.max }

  func start(client: VisorClient, session: String, block: String) {
    let changed = target?.session != session || target?.block != block || target?.client.server != client.server

    if changed {
      serverSnapshot = nil
      pendingModel = nil
      pendingModelFrom = nil
      items = []
      error = nil
      limit = TerminalChatLimits.server.default
      loadingEarlier = false
      earlierAnchor = nil
      pendingAnchorCandidates = []
      selectedSessionId = nil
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
    guard !loadingEarlier, canLoadEarlier else { return }

    let limits = TerminalChatLimits.server

    pendingAnchorCandidates = Self.anchorCandidates(from: items)
    limit = min(limit + limits.step, limits.max)
    loadingEarlier = true
    connect(keepStatus: true)
  }

  func selectSession(_ sessionId: String?) {
    guard selectedSessionId != sessionId else { return }

    selectedSessionId = sessionId
    pendingModel = nil
    pendingModelFrom = nil
    limit = TerminalChatLimits.server.default
    loadingEarlier = false
    earlierAnchor = nil
    pendingAnchorCandidates = []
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

  func consumeEarlierAnchor() {
    earlierAnchor = nil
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

    guard let target else { return }

    error = nil
    if !keepStatus { status = .connecting }

    let next = RexConnection.chatStream(
      target.client, session: target.session, block: target.block, sessionId: selectedSessionId, limit: limit)

    next.start(
      status: { [weak self] status in
        await MainActor.run {
          guard let self else { return }

          // Avoid flashing the connection banner while silently re-opening SSE for pagination.
          if self.loadingEarlier && status == .connecting { return }

          self.status = status
        }
      },
      refused: { [weak self] problem in
        await MainActor.run { self?.refused(problem) }
      },
      handle: { [weak self] event in
        guard let snapshot = RexConnection.chatSnapshot(from: event) else { return }

        await MainActor.run { self?.apply(snapshot) }
      })
    stream = next
  }

  private func refused(_ problem: VisorError) {
    stop()
    error = problem.message
  }

  private func apply(_ next: TerminalChatSnapshot) {
    let wasLoadingEarlier = loadingEarlier
    let sessionChanged = serverSnapshot?.sessionId != next.sessionId
    let nextItems = Timeline.items(next.messages, tools: next.tools)

    if sessionChanged || (pendingModel != nil && next.model != pendingModelFrom) {
      pendingModel = nil
      pendingModelFrom = nil
    }

    serverSnapshot = next
    if nextItems != items { items = nextItems }
    error = next.error
    loadingEarlier = false

    if wasLoadingEarlier {
      let existingIds = Set(nextItems.map(\.id))

      earlierAnchor = pendingAnchorCandidates.first(where: { existingIds.contains($0) })
      earlierRevision += 1
    } else {
      earlierAnchor = nil
    }

    pendingAnchorCandidates = []
  }

  /// Picks stable item IDs right at the top of the current page. Preferring plain messages avoids
  /// losing the anchor when a leading tool batch merges with earlier tool calls.
  private static func anchorCandidates(from items: [TimelineItem]) -> [String] {
    var candidates: [String] = []

    for item in items.prefix(3) {
      if case .message = item { candidates.append(item.id) }
    }

    for item in items.prefix(3) where !candidates.contains(item.id) {
      candidates.append(item.id)
    }

    return candidates
  }
}
