import Foundation
import Observation
import VisorKit

/// What one Visor shows live: its dashboard from the event stream, and Needs you beside it, which the
/// widgets and Live Activities follow.
@Observable
final class LiveDashboard {
  private(set) var dashboard: Dashboard?
  /// Needs you as the server lists it, with its wording and actions.
  private(set) var needs = Needs()
  /// Whether Needs you has been read from this Visor yet.
  private(set) var needsLoaded = false
  /// What this version couldn't read from the server, shown rather than leaving Home blank.
  private(set) var problem: String?
  private(set) var status: StreamStatus = .connecting
  @ObservationIgnored private var client: VisorClient?
  @ObservationIgnored private var stream: LiveStream?
  @ObservationIgnored private var needsRefresh: Task<Void, Never>?
  @ObservationIgnored private var arrived: (Dashboard) -> Void = { _ in }

  /// Follows a Visor's dashboard in place of the last one's, calling `arrived` with each; nil stops.
  /// `signedOut` hears when Visor refuses the stream because the session ended.
  func follow(
    _ client: VisorClient?, arrived: @escaping (Dashboard) -> Void, signedOut: @escaping @Sendable () async -> Void
  ) {
    stream?.stop()
    stream = nil
    needsRefresh?.cancel()
    self.client = client
    self.arrived = arrived
    dashboard = nil
    needs = Needs()
    needsLoaded = false
    problem = nil
    status = .connecting

    guard let client else { return }

    let stream = LiveStream(client: client, path: "/api/events")

    stream.start(
      status: { [weak self] status in await MainActor.run { self?.status = status } },
      refused: { [weak self] error in
        if error.signedOut { return await signedOut() }

        await MainActor.run { self?.problem = error.message }
      },
      handle: { [weak self] event in
        guard event.kind == .dashboard else { return }

        do {
          let dashboard = try JSONDecoder().decode(Dashboard.self, from: Data(event.data.utf8))

          await MainActor.run {
            self?.show(dashboard)
            self?.refreshNeeds()
          }
        } catch {
          let summary = (error as? DecodingError)?.summary ?? error.localizedDescription

          await MainActor.run { self?.problem = "This version of the app can't read Visor's dashboard (\(summary))." }
        }
      })
    self.stream = stream
  }

  /// Why the stream can't connect, while it can't.
  var trouble: StreamTrouble? {
    guard case .failing(let trouble) = status else { return nil }

    return trouble
  }

  /// Back in front, or the network changed: a stream waiting to retry, or one Visor refused, tries
  /// again at once.
  func reconnect() { stream?.reconnect() }

  /// Reads the dashboard and Needs you now, for a pull to refresh. A failure keeps what's shown, and
  /// the stream carries on retrying.
  func refresh() async {
    guard let client else { return }

    if let dashboard = try? await client.get("/api/dashboard", as: Dashboard.self), client === self.client {
      show(dashboard)
    }

    await loadNeeds()
  }

  /// Reads Needs you again soon after the dashboard moves.
  func refreshNeeds(after delay: Duration = .milliseconds(300)) {
    needsRefresh?.cancel()
    needsRefresh = Task {
      try? await Task.sleep(for: delay)

      guard !Task.isCancelled else { return }

      await loadNeeds()
    }
  }

  private func loadNeeds() async {
    guard let client else { return }

    let path = VisorClient.path("/api/needs", ["timeZone": TimeZone.current.identifier])

    let read = try? await client.get(path, as: Needs.self)

    guard client === self.client else { return }

    needsLoaded = true

    guard let read else { return }

    needs = read
    Surfaces.update(needs: needs, dashboard: dashboard)
  }

  private func show(_ dashboard: Dashboard) {
    self.dashboard = dashboard
    problem = nil
    Surfaces.update(needs: needs, dashboard: dashboard)
    Appearance.update(dashboard)
    arrived(dashboard)
  }
}
