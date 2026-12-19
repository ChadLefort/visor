import Foundation
import Observation
import VisorKit

@Observable
final class LiveDashboard {
  private struct Snapshot {
    let dashboard: Dashboard?
    let needs: Needs
    let needsLoaded: Bool
  }

  private(set) var dashboard: Dashboard?
  private(set) var needs = Needs()
  private(set) var needsLoaded = false
  private(set) var needsProblem: String?
  private(set) var problem: String?
  private(set) var status: StreamStatus = .connecting
  @ObservationIgnored private var client: VisorClient?
  @ObservationIgnored private var cache: [URL: Snapshot] = [:]
  @ObservationIgnored private var stream: LiveStream?
  @ObservationIgnored private var needsStream: LiveStream?
  @ObservationIgnored private var arrived: (Dashboard) -> Void = { _ in }
  @ObservationIgnored private var surfaces = true
  nonisolated private static let decoder = JSONDecoder()

  func follow(
    _ client: VisorClient?, surfaces: Bool, arrived: @escaping (Dashboard) -> Void,
    signedOut: @escaping @Sendable () async -> Void
  ) {
    if let previous = self.client, previous.server.origin != client?.server.origin,
      dashboard != nil || needsLoaded
    {
      cache[previous.server.origin] = Snapshot(dashboard: dashboard, needs: needs, needsLoaded: needsLoaded)
    }

    stream?.stop()
    stream = nil
    needsStream?.stop()
    needsStream = nil
    self.client = client
    self.surfaces = surfaces
    self.arrived = arrived
    needsProblem = nil
    problem = nil

    guard let client else {
      cache = [:]
      dashboard = nil
      needs = Needs()
      needsLoaded = false
      status = .connecting

      return
    }

    if let cached = cache[client.server.origin] {
      dashboard = cached.dashboard
      needs = cached.needs
      needsLoaded = cached.needsLoaded
      if let cachedDashboard = cached.dashboard { Appearance.update(cachedDashboard) }
    } else {
      dashboard = nil
      needs = Needs()
      needsLoaded = false
    }

    status = .connecting
    stream = followDashboard(client, signedOut: signedOut)
    needsStream = followNeeds(client)
  }

  func reconnect() {
    stream?.reconnect()
    needsStream?.reconnect()
  }

  func refresh() async {
    guard let client else { return }

    async let dashboardTask = try? client.dashboard()
    async let needsTask: Result<Needs, any Error> = {
      do { return .success(try await client.needs()) } catch { return .failure(error) }
    }()

    if let dashboard = await dashboardTask, client === self.client {
      show(dashboard)
    }

    switch await needsTask {
    case .success(let read):
      if client === self.client { show(read) }
    case .failure(let error):
      if client === self.client { couldntRead(VisorError.reaching(client.host, failed: error)?.message) }
    }
  }

  private func followDashboard(_ client: VisorClient, signedOut: @escaping @Sendable () async -> Void) -> LiveStream {
    let stream = client.dashboardStream()

    stream.start(
      status: { [weak self] status in
        await MainActor.run {
          guard self?.client === client else { return }

          self?.status = status
        }
      },
      refused: { [weak self] error in
        let stillCurrent = await MainActor.run { self?.client === client }

        guard stillCurrent else { return }

        if error.signedOut { return await signedOut() }

        await MainActor.run {
          if self?.client === client { self?.problem = error.message }
        }
      },
      handle: { [weak self] event in
        guard event.kind == .dashboard else { return }

        do {
          let dashboard = try Self.decoder.decode(Dashboard.self, from: Data(event.data.utf8))

          await MainActor.run {
            if self?.client === client { self?.show(dashboard) }
          }
        } catch {
          let summary = (error as? DecodingError)?.summary ?? error.localizedDescription

          await MainActor.run {
            if self?.client === client {
              self?.problem = "This version of the app can't read Visor's dashboard (\(summary))."
            }
          }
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

        await MainActor.run {
          if self?.client === client { self?.couldntRead(trouble.problem.message) }
        }
      },
      refused: { [weak self] error in
        if error.signedOut { return }

        await MainActor.run {
          if self?.client === client { self?.couldntRead(error.message) }
        }
      },
      handle: { [weak self] event in
        do {
          guard let needs = try Needs(event) else { return }

          await MainActor.run {
            if self?.client === client { self?.show(needs) }
          }
        } catch {
          let summary = (error as? DecodingError)?.summary ?? error.localizedDescription

          await MainActor.run {
            if self?.client === client {
              self?.couldntRead("This version of the app can't read Needs you (\(summary)).")
            }
          }
        }
      })

    return stream
  }

  private func show(_ needs: Needs) {
    self.needs = needs
    needsLoaded = true
    needsProblem = nil

    if surfaces {
      Surfaces.update(needs: needs, dashboard: dashboard, client: client)
      Surfaces.arrived(needs)
    }
  }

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
