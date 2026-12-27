import Foundation
import Observation
import VisorKit

@Observable
final class LiveDashboard {
  private(set) var needsProblem: String?
  private(set) var problem: String?
  private(set) var status: StreamStatus = .connecting
  private(set) var rail = RailShape(nil)
  private var queries: QueryStore?
  private var dashboardCell: Cached<Dashboard>?
  private var needsCell: Cached<Needs>?
  @ObservationIgnored private var client: VisorClient?
  @ObservationIgnored private var holding: Task<Void, Never>?
  @ObservationIgnored private var shownDashboard: Dashboard?
  @ObservationIgnored private var stream: LiveStream?
  @ObservationIgnored private var needsStream: LiveStream?
  @ObservationIgnored private var arrived: (Dashboard) -> Void = { _ in }
  @ObservationIgnored private var noticed: (ServerSentEvent) -> Void = { _ in }
  @ObservationIgnored private var reached: () -> Void = {}
  @ObservationIgnored private var surfaces = true
  nonisolated private static let decoder = JSONDecoder()

  var dashboard: Dashboard? { dashboardCell?.value }
  var kept: Bool { dashboardCell?.updated == nil }
  var needs: Needs { needsCell?.value ?? Needs() }
  var needsLoaded: Bool { needsCell?.value != nil }

  func follow(
    _ queries: QueryStore?, surfaces: Bool, arrived: @escaping (Dashboard) -> Void,
    noticed: @escaping (ServerSentEvent) -> Void = { _ in }, reached: @escaping () -> Void = {},
    signedOut: @escaping @Sendable () async -> Void
  ) {
    holding?.cancel()
    holding = nil
    shownDashboard = nil
    stream?.stop()
    stream = nil
    needsStream?.stop()
    needsStream = nil
    self.queries = queries
    dashboardCell = queries?[ChatsService.dashboard]
    needsCell = queries?[NeedsService.needs]
    shape(for: dashboard)
    client = queries?.client
    self.surfaces = surfaces
    self.arrived = arrived
    self.noticed = noticed
    self.reached = reached
    needsProblem = nil
    problem = nil

    status = .connecting

    guard let queries, let client else { return }

    holding = hold(queries)
    stream = followDashboard(client, signedOut: signedOut)
    needsStream = followNeeds(client)
  }

  private func hold(_ queries: QueryStore) -> Task<Void, Never>? {
    guard let dashboard = dashboardCell, let needs = needsCell else { return nil }

    return Task { [weak self] in
      async let _ = dashboard.hold()
      async let _ = needs.hold()

      for await (board, list) in Observations({ (dashboard.value, needs.value) }) {
        guard let self, self.queries === queries else { return }

        shown(dashboard.updated == nil ? nil : board, needs.updated == nil ? nil : list, kept: board)
      }
    }
  }

  func reconnect() {
    stream?.reconnect()
    needsStream?.reconnect()
  }

  func wake() {
    stream?.wake()
    needsStream?.wake()
  }

  func restart() {
    stream?.restart()
    needsStream?.restart()
  }

  func refresh() async {
    guard let queries, let dashboard = dashboardCell, let needs = needsCell else { return }

    async let dashboardRead: Void = dashboard.refresh()
    async let needsRead: Void = needs.refresh()

    _ = await (dashboardRead, needsRead)

    if queries === self.queries { couldntRead(needs.problem) }
  }

  private func followDashboard(
    _ client: VisorClient, signedOut: @escaping @Sendable () async -> Void
  ) -> LiveStream {
    let stream = client.dashboardStream()

    stream.start(
      status: { [weak self] status in
        await MainActor.run {
          guard self?.client === client else { return }

          let was = self?.status == .connected

          self?.status = status

          if was != (status == .connected) { self?.reached() }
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
        guard event.kind == .dashboard else {
          return await MainActor.run {
            if self?.client === client { self?.noticed(event) }
          }
        }

        do {
          let data = Data(event.data.utf8)
          let dashboard = try Self.decoder.decode(Dashboard.self, from: data)

          await MainActor.run {
            if self?.client === client { self?.queries?.set(ChatsService.dashboard, dashboard, saving: data) }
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
            if self?.client === client { self?.queries?.set(NeedsService.needs, needs, saving: Data(event.data.utf8)) }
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

  private func couldntRead(_ problem: String?) {
    guard !needsLoaded, let problem else { return }

    needsProblem = problem
  }

  private func shape(for dashboard: Dashboard?) {
    let shape = RailShape(dashboard)

    if rail != shape { rail = shape }
  }

  private func shown(_ dashboard: Dashboard?, _ needs: Needs?, kept: Dashboard?) {
    shape(for: dashboard ?? kept)

    if let kept, dashboard == nil { Appearance.update(kept) }

    if needs != nil { needsProblem = nil }

    if surfaces, dashboard != nil || needs != nil {
      Surfaces.update(needs: needs ?? self.needs, dashboard: dashboard ?? self.dashboard, client: client)

      if let needs { Surfaces.arrived(needs) }
    }

    guard let dashboard, dashboard != shownDashboard else { return }

    shownDashboard = dashboard
    problem = nil
    Appearance.update(dashboard)
    arrived(dashboard)
  }
}
