import Foundation
import Observation
import VisorKit

/// What one Visor shows live: its dashboard and Needs you, each from its own event stream, which the
/// widgets and Live Activities follow.
@Observable
final class LiveDashboard {
  private(set) var dashboard: Dashboard?
  /// Needs you as the server lists it, with its wording and actions.
  private(set) var needs = Needs()
  private(set) var needsLoaded = false
  /// Why Needs you couldn't be read, until it has been once.
  private(set) var needsProblem: String?
  /// What this version couldn't read from the server, shown rather than leaving Home blank.
  private(set) var problem: String?
  private(set) var status: StreamStatus = .connecting
  @ObservationIgnored private var client: VisorClient?
  @ObservationIgnored private var stream: LiveStream?
  @ObservationIgnored private var needsStream: LiveStream?
  @ObservationIgnored private var arrived: (Dashboard) -> Void = { _ in }
  @ObservationIgnored private var surfaces = true

  /// Follows a Visor's dashboard and Needs you in place of the last one's, calling `arrived` with
  /// each dashboard; nil stops. `signedOut` hears when Visor refuses the dashboard's stream because
  /// the session ended. Only this phone's own Visor sets `surfaces`, since the widgets' and Live
  /// Activity's buttons act there.
  func follow(
    _ client: VisorClient?, surfaces: Bool, arrived: @escaping (Dashboard) -> Void,
    signedOut: @escaping @Sendable () async -> Void
  ) {
    stream?.stop()
    stream = nil
    needsStream?.stop()
    needsStream = nil
    self.client = client
    self.surfaces = surfaces
    self.arrived = arrived
    dashboard = nil
    needs = Needs()
    needsLoaded = false
    needsProblem = nil
    problem = nil
    status = .connecting

    guard let client else { return }

    stream = followDashboard(client, signedOut: signedOut)
    needsStream = followNeeds(client)
  }

  /// Back in front, or the network changed: a stream waiting to retry, or one Visor refused, tries
  /// again at once.
  func reconnect() {
    stream?.reconnect()
    needsStream?.reconnect()
  }

  /// Reads the dashboard and Needs you now, for a pull to refresh. A failure keeps what's shown, and
  /// the streams carry on retrying.
  func refresh() async {
    guard let client else { return }

    if let dashboard = try? await client.dashboard(), client === self.client {
      show(dashboard)
    }

    do {
      let read = try await client.needs()

      if client === self.client { show(read) }
    } catch {
      if client === self.client { couldntRead(VisorError.reaching(client.host, failed: error)?.message) }
    }
  }

  private func followDashboard(_ client: VisorClient, signedOut: @escaping @Sendable () async -> Void) -> LiveStream {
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

          await MainActor.run { self?.show(dashboard) }
        } catch {
          let summary = (error as? DecodingError)?.summary ?? error.localizedDescription

          await MainActor.run { self?.problem = "This version of the app can't read Visor's dashboard (\(summary))." }
        }
      })

    return stream
  }

  // A session that ended is the dashboard's stream to report, so this one doesn't sign out twice.
  private func followNeeds(_ client: VisorClient) -> LiveStream {
    let stream = client.needsStream()

    stream.start(
      status: { [weak self] status in
        guard let trouble = status.trouble else { return }

        await MainActor.run { self?.couldntRead(trouble.problem.message) }
      },
      refused: { [weak self] error in
        if error.signedOut { return }

        await MainActor.run { self?.couldntRead(error.message) }
      },
      handle: { [weak self] event in
        do {
          guard let needs = try Needs(event) else { return }

          await MainActor.run { self?.show(needs) }
        } catch {
          let summary = (error as? DecodingError)?.summary ?? error.localizedDescription

          await MainActor.run { self?.couldntRead("This version of the app can't read Needs you (\(summary)).") }
        }
      })

    return stream
  }

  private func show(_ needs: Needs) {
    self.needs = needs
    needsLoaded = true
    needsProblem = nil

    if surfaces { Surfaces.update(needs: needs, dashboard: dashboard, client: client) }
  }

  // Once Needs you has been read, a later failure keeps its rows.
  private func couldntRead(_ problem: String?) {
    guard !needsLoaded, let problem else { return }

    needsProblem = problem
  }

  private func show(_ dashboard: Dashboard) {
    self.dashboard = dashboard
    problem = nil

    if surfaces { Surfaces.update(needs: needs, dashboard: dashboard, client: client) }

    Appearance.update(dashboard)
    arrived(dashboard)
  }
}
