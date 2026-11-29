import Observation
import SwiftUI
import TerminalCore
import VisorKit

/// A Rex session on the phone as it is on the Mac: its tabs and panes, the one pane on screen, and
/// the owner's keys acting on it through Visor. Switching panes has the host put that pane's
/// terminal on screen; an action that moves Rex's focus, like a split or a new tab, takes the phone
/// along.
@Observable
final class RexWorkspace {
  private(set) var session: String
  private(set) var block: String
  var failure: String?
  var switching = false
  /// Each pane's screen as the grid last read it, which a card shows until it reads it again.
  @ObservationIgnored var screens: [String: Terminal] = [:]
  private(set) var acting: RexAction?
  @ObservationIgnored weak var host: TerminalHost?
  private let client: VisorClient
  private let list: RexList

  init(client: VisorClient, list: RexList, session: String, block: String) {
    self.client = client
    self.list = list
    self.session = session
    self.block = block
    list.noteActive(block)
  }

  var rex: RexSessions? { list.sessions }

  var current: RexSessions.Spot? { rex?.locate(block) }

  var title: String { current?.title ?? "Rex" }

  var note: String? { failure ?? list.failure }

  func highlighted(in window: RexSessions.Window) -> String? {
    window.panes.contains(where: { $0.id == block }) ? block : list.highlighted(in: window)
  }

  /// The owner's key for an action, written short, like `^b,%`.
  func keys(_ action: RexAction) -> String? {
    rex?.keys[action.keyName].map(RexKeys.display)
  }

  func load() async {
    await list.load(client)
  }

  /// Puts a pane on screen, keeping the bar as it was.
  func show(session: String, block: String, keepSwitching: Bool = false) {
    if !keepSwitching { switching = false }

    guard block != self.block || session != self.session else { return }

    do {
      try host?.show(RexConnection(client: client, session: session, block: block))
    } catch {
      failure = error.localizedDescription
      return
    }

    self.session = session
    self.block = block
    list.noteActive(block)
  }

  /// After a menu action closes the active pane or session, retargets the terminal to a surviving
  /// pane without dismissing the quick menu. Returns false when no Rex panes remain.
  func reconcileAfterChange() -> Bool {
    if rex?.locate(block) != nil { return true }

    if let focused = rex?.focused(in: session) {
      show(session: session, block: focused, keepSwitching: switching)
      return true
    }

    for other in rex?.sessions ?? [] {
      if let focused = rex?.focused(in: other.id) {
        show(session: other.id, block: focused, keepSwitching: switching)
        return true
      }
    }

    return false
  }

  func paneEnded() {
    Task {
      await load()

      if rex?.locate(block) == nil, let focused = rex?.focused(in: session) {
        show(session: session, block: focused, keepSwitching: switching)
      }
    }
  }

  func run(_ action: RexAction) {
    let (session, block) = (self.session, self.block)

    perform(action) { client in try await RexConnection.act(client, session: session, block: block, action) }
  }

  func newWindow(in session: String) {
    let block = session == self.session ? self.block : nil

    perform(.command(.newTab)) { client in
      try await RexConnection.act(client, session: session, block: block, .command(.newTab))
    }
  }

  func startSession() {
    perform(nil) { try await RexConnection.startSession($0) }
  }

  func perform(
    _ action: RexAction?, _ call: @escaping (VisorClient) async throws -> (session: String, block: String)?
  ) {
    acting = action
    failure = nil

    Task {
      defer { acting = nil }

      do {
        let focus = try await call(client)

        await load()

        if let focus { show(session: focus.session, block: focus.block) }
      } catch is CancellationError {
        return
      } catch {
        failure = error.localizedDescription
      }
    }
  }
}

/// The Rex sessions on Visor's machine, read for the terminal list and every Rex pane alike, so
/// they show the same layout.
@Observable
final class RexList {
  private(set) var sessions: RexSessions?
  private(set) var failure: String?
  private var statuses: [String: RexStatus] = [:]
  /// Last pane viewed on the phone per window, cleared if Rex moves focus elsewhere on the Mac.
  private var recent: [String: String] = [:]
  @ObservationIgnored private var pendingActiveBlock: String?
  @ObservationIgnored private var lastFocused: [String: String] = [:]
  @ObservationIgnored private var server: URL?
  @ObservationIgnored private var stream: LiveStream?
  @ObservationIgnored private var followers = 0
  /// So a list read that began before a stream change doesn't put back the status it replaced.
  @ObservationIgnored private var changedAt: [String: Int] = [:]
  @ObservationIgnored private var changes = 0

  func status(of pane: RexSessions.Pane) -> RexStatus { statuses[pane.id] ?? .idle }

  func noteActive(_ block: String) {
    if let spot = sessions?.locate(block) {
      recent[spot.window.id] = block
      pendingActiveBlock = nil
    } else {
      pendingActiveBlock = block
    }
  }

  func highlighted(in window: RexSessions.Window) -> String? {
    if let block = recent[window.id], window.panes.contains(where: { $0.id == block }) { return block }

    return window.shown
  }

  func focused(in session: String) -> String? {
    guard let found = sessions?.sessions.first(where: { $0.id == session }) else { return nil }

    let window = found.windows.first { $0.id == found.active } ?? found.windows.first

    return window.flatMap { highlighted(in: $0) }
  }

  /// Views overlap as one pushes or pops another, so each `follow` pairs with a `stopFollowing`.
  func follow(_ client: VisorClient) {
    followers += 1
    stream?.stop()

    let stream = RexConnection.statusStream(client)

    stream.start(
      // Changes made while the stream was down only show in a fresh read.
      onOpen: { [weak self] in await self?.load(client) },
      handle: { [weak self] event in
        // A pane that starts or leaves an agent CLI gains or loses its chat view, which a read shows.
        if event.kind == .program {
          await self?.load(client)

          return
        }

        guard let change = RexConnection.status(from: event) else { return }

        await MainActor.run { self?.streamed(change.block, change.status) }
      })
    self.stream = stream
  }

  private func streamed(_ block: String, _ status: RexStatus) {
    changedAt[block] = changes
    changes += 1
    statuses[block] = status
  }

  func stopFollowing() {
    followers = max(followers - 1, 0)

    guard followers == 0 else { return }

    stream?.stop()
    stream = nil
  }

  func load(_ client: VisorClient) async {
    let origin = client.server.origin

    if origin != server {
      server = origin
      sessions = nil
      statuses = [:]
      recent = [:]
      pendingActiveBlock = nil
      lastFocused = [:]
      failure = nil
    }

    let since = changes

    do {
      let read = try await RexConnection.sessions(client)

      guard origin == server else { return }

      reconcileFocus(in: read)
      sessions = read
      for pane in read.sessions.flatMap(\.windows).flatMap(\.panes) where changedAt[pane.id, default: -1] < since {
        statuses[pane.id] = pane.status
      }
      failure = nil
    } catch is CancellationError {
      return
    } catch let error as URLError where error.code == .cancelled {
      return
    } catch {
      guard origin == server else { return }

      failure = error.localizedDescription
    }
  }

  private func reconcileFocus(in read: RexSessions) {
    let windows = read.sessions.flatMap(\.windows)
    var validPanesByWindow: [String: Set<String>] = [:]

    for window in windows {
      validPanesByWindow[window.id] = Set(window.panes.map(\.id))

      if let focused = window.focused, let previous = lastFocused[window.id], previous != focused {
        recent.removeValue(forKey: window.id)
      }

      lastFocused[window.id] = window.focused
    }

    recent = recent.filter { windowId, paneId in validPanesByWindow[windowId]?.contains(paneId) == true }
    lastFocused = lastFocused.filter { validPanesByWindow[$0.key] != nil }

    if let pending = pendingActiveBlock, let spot = read.locate(pending) {
      recent[spot.window.id] = pending
      pendingActiveBlock = nil
    }
  }
}
