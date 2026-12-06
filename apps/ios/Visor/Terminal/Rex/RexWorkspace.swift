import Observation
import SwiftUI
import TerminalCore
import VisorKit

@Observable
final class RexWorkspace {
  private(set) var session: String
  private(set) var block: String
  var failure: String?
  var switching = false
  @ObservationIgnored var screens: [String: Terminal] = [:]
  private(set) var acting: RexAction?
  @ObservationIgnored weak var host: TerminalHost?
  let client: VisorClient
  let list: RexList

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

  func keys(_ action: RexAction) -> String? {
    rex?.keys[action.keyName].map(RexKeys.display)
  }

  func load() async {
    await list.load(client)
  }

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

final class LinkedRexLists {
  private var lists: [String: RexList] = [:]

  var all: [RexList] { Array(lists.values) }

  func list(for member: LinkMember) -> RexList {
    if let list = lists[member.url] { return list }

    let list = RexList()

    lists[member.url] = list

    return list
  }

  func forget() { lists = [:] }
}

@Observable
final class RexList {
  private(set) var sessions: RexSessions?
  private(set) var error: Error?
  private var statuses: [String: RexStatus] = [:]
  private var recent: [String: String] = [:]
  @ObservationIgnored private var pendingActiveBlock: String?
  @ObservationIgnored private var lastFocused: [String: String] = [:]
  @ObservationIgnored private var server: URL?
  @ObservationIgnored private var stream: LiveStream?
  @ObservationIgnored private var followed: VisorClient?
  @ObservationIgnored private var followers = 0
  /// So a list read that began before a stream change doesn't put back the status it replaced.
  @ObservationIgnored private var changedAt: [String: Int] = [:]
  @ObservationIgnored private var changes = 0
  @ObservationIgnored private var reading: Task<Void, Never>?
  @ObservationIgnored private var asked = 0
  @ObservationIgnored private var askedBy: VisorClient?

  var failure: String? { error?.localizedDescription }

  func status(of pane: RexSessions.Pane) -> RexStatus { statuses[pane.id] ?? pane.status }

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

  /// Views overlap as one pushes or pops another, so each `follow` pairs with a `stopFollowing`.
  func follow(_ client: VisorClient) {
    followers += 1
    followed = client
    stream?.stop()

    let stream = RexConnection.statusStream(client)

    stream.start(
      onOpen: { [weak self] in await self?.load(client) },
      handle: { [weak self] event in
        if event.kind == .sessions {
          Task { @MainActor in await self?.load(client) }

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

  // oxlint-disable-next-line visor/comments
  // After the phone sleeps, a stream can still look open though what Rex sent meanwhile is lost, so a list on
  // screen is read again.
  func wake() async {
    guard let followed, let stream else { return }

    stream.reconnect()
    await load(followed)
  }

  func stopFollowing() {
    followers = max(followers - 1, 0)

    guard followers == 0 else { return }

    stream?.stop()
    stream = nil
    followed = nil
  }

  // oxlint-disable-next-line visor/comments
  // Rex's changes come in bursts, so a load asked for mid-read waits for one more read with the latest client
  // instead of starting its own. The reads run in their own task, so a cancelled caller doesn't end them for others,
  // and a switch to another Visor cancels them rather than wait on the old one.
  func load(_ client: VisorClient) async {
    let origin = client.server.origin

    if origin != server {
      server = origin
      sessions = nil
      statuses = [:]
      recent = [:]
      pendingActiveBlock = nil
      lastFocused = [:]
      error = nil
      reading?.cancel()
      reading = nil
    }

    asked += 1
    askedBy = client

    let reading =
      reading
      ?? Task {
        var answered = 0

        while answered < asked, !Task.isCancelled, let client = askedBy {
          answered = asked
          await read(client)
        }

        if !Task.isCancelled { self.reading = nil }
      }

    self.reading = reading
    await reading.value
  }

  private func read(_ client: VisorClient) async {
    let origin = client.server.origin
    let since = changes

    do {
      let read = try await RexConnection.sessions(client)

      guard origin == server else { return }

      reconcileFocus(in: read)
      sessions = read
      for pane in read.sessions.flatMap(\.windows).flatMap(\.panes) where changedAt[pane.id, default: -1] < since {
        statuses[pane.id] = pane.status
      }
      error = nil
    } catch is CancellationError {
      return
    } catch let error as URLError where error.code == .cancelled {
      return
    } catch {
      guard origin == server else { return }

      self.error = error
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
