import Foundation
import OSLog
import Observation

@MainActor
@Observable
public final class RexList {
  private static let log = Logger(subsystem: "visor", category: "terminal")

  public private(set) var sessions: RexSessions?
  public private(set) var error: Error?
  private var statuses: [String: RexStatus] = [:]
  private var recent: [String: String] = [:]
  @ObservationIgnored private var pendingActiveBlock: String?
  @ObservationIgnored private var lastFocused: [String: String] = [:]
  @ObservationIgnored private var server: URL?
  @ObservationIgnored private var seen: [URL: RexSessions] = [:]
  @ObservationIgnored private var stream: LiveStream?
  @ObservationIgnored private var followed: VisorClient?
  @ObservationIgnored private var followers = 0
  // oxlint-disable-next-line visor/comments -- Rex list reads race its stream
  /// So a list read that began before a stream change doesn't put back the status it replaced.
  @ObservationIgnored private var changedAt: [String: Int] = [:]
  @ObservationIgnored private var changes = 0
  @ObservationIgnored private var reading: Task<Void, Never>?
  @ObservationIgnored private var asked = 0
  @ObservationIgnored private var askedBy: VisorClient?

  public init() {}

  public var failure: String? { error?.localizedDescription }

  public func status(of pane: RexSessions.Pane) -> RexStatus { statuses[pane.id] ?? pane.status }

  public func noteActive(_ block: String) {
    if let spot = sessions?.locate(block) {
      recent[spot.window.id] = block
      pendingActiveBlock = nil
    } else {
      pendingActiveBlock = block
    }
  }

  public func highlighted(in window: RexSessions.Window) -> String? {
    if let block = recent[window.id], window.panes.contains(where: { $0.id == block }) { return block }

    return window.shown
  }

  public func attach(_ client: VisorClient?) {
    let origin = client?.server.origin

    guard origin != server else { return }

    reset(for: origin)

    guard let client else {
      seen = [:]
      followers = 0
      stream?.stop()
      stream = nil
      followed = nil

      return
    }

    if followers > 0 {
      followed = client
      startStream(client)
    }
  }

  // oxlint-disable-next-line visor/comments -- SwiftUI navigation overlaps views
  /// Views overlap as one pushes or pops another, so each `follow` pairs with a `stopFollowing`.
  public func follow(_ client: VisorClient) {
    if client.server.origin != server { reset(for: client.server.origin) }

    followers += 1
    followed = client
    startStream(client)
  }

  private func startStream(_ client: VisorClient) {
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

  private func reset(for origin: URL?) {
    server = origin
    sessions = origin.flatMap { seen[$0] }
    statuses = [:]
    recent = [:]
    pendingActiveBlock = nil
    lastFocused = [:]
    error = nil
    reading?.cancel()
    reading = nil
    askedBy = nil
  }

  private func streamed(_ block: String, _ status: RexStatus) {
    changedAt[block] = changes
    changes += 1
    statuses[block] = status
  }

  // oxlint-disable-next-line visor/comments -- iOS sleep drops streams silently
  // After the phone sleeps, a stream can still look open though what Rex sent meanwhile is lost, so a list on
  // screen is read again.
  public func wake() async {
    guard let followed, let stream else { return }

    stream.reconnect()
    await load(followed)
  }

  public func stopFollowing() {
    followers = max(followers - 1, 0)

    guard followers == 0 else { return }

    stream?.stop()
    stream = nil
    followed = nil
  }

  // oxlint-disable-next-line visor/comments -- Rex sends changes in bursts
  // Rex's changes come in bursts, so a load asked for mid-read waits for one more read with the latest client
  // instead of starting its own. The reads run in their own task, so a cancelled caller doesn't end them for others,
  // and a switch to another Visor cancels them rather than wait on the old one.
  public func load(_ client: VisorClient) async {
    let origin = client.server.origin

    if origin != server { reset(for: origin) }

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
      seen[origin] = read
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

      Self.log.notice(
        "Rex sessions read failed on \(client.server.origin.absoluteString, privacy: .public): \(String(describing: error), privacy: .public)"
      )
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
