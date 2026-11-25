import Observation
import SwiftUI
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
  private(set) var acting: RexAction?
  @ObservationIgnored weak var host: TerminalHost?
  private let client: VisorClient
  private let list: RexList

  init(client: VisorClient, list: RexList, session: String, block: String) {
    self.client = client
    self.list = list
    self.session = session
    self.block = block
  }

  var rex: RexSessions? { list.sessions }

  var current: RexSessions.Spot? { rex?.locate(block) }

  var title: String { current?.title ?? "Rex" }

  var note: String? { failure ?? list.failure }

  /// The owner's key for an action, written short, like `^b,%`.
  func keys(_ action: RexAction) -> String? {
    rex?.keys[action.keyName].map(RexKeys.display)
  }

  func load() async {
    await list.load(client)
  }

  /// Puts a pane on screen, keeping the bar as it was.
  func show(session: String, block: String) {
    switching = false

    guard block != self.block || session != self.session else { return }

    do {
      try host?.show(RexConnection(client: client, session: session, block: block))
    } catch {
      failure = error.localizedDescription
      return
    }

    self.session = session
    self.block = block
  }

  func step(_ by: Int) {
    guard let current, current.window.panes.count > 1 else { return }

    let panes = current.window.panes
    let next = panes[(current.index + by + panes.count) % panes.count]

    show(session: current.session.id, block: next.id)
  }

  func paneEnded() {
    Task {
      await load()

      if rex?.locate(block) == nil, let focused = rex?.focused(in: session) {
        show(session: session, block: focused)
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
  /// What each pane's program reports: the list's reading, then each change the stream brings.
  private var statuses: [String: RexStatus] = [:]
  @ObservationIgnored private var server: URL?
  @ObservationIgnored private var stream: LiveStream?

  func status(of pane: RexSessions.Pane) -> RexStatus { statuses[pane.id] ?? .idle }

  /// Keeps the statuses current while the list is on screen, reading the list again each time the
  /// stream connects, so a change missed while it was down shows.
  func follow(_ client: VisorClient) {
    stream?.stop()

    let stream = RexConnection.statusStream(client)

    stream.start(
      onOpen: { [weak self] in await self?.load(client) },
      handle: { [weak self] event in
        guard let change = RexConnection.status(from: event) else { return }

        await MainActor.run { self?.statuses[change.block] = change.status }
      })
    self.stream = stream
  }

  func stopFollowing() {
    stream?.stop()
    stream = nil
  }

  func load(_ client: VisorClient) async {
    let origin = client.server.origin

    if origin != server {
      server = origin
      sessions = nil
      statuses = [:]
      failure = nil
    }

    do {
      let read = try await RexConnection.sessions(client)

      guard origin == server else { return }

      sessions = read
      statuses = read.sessions.flatMap(\.windows).flatMap(\.panes).reduce(into: [:]) { $0[$1.id] = $1.status ?? .idle }
      failure = nil
    } catch {
      guard origin == server else { return }

      failure = error.localizedDescription
    }
  }
}
