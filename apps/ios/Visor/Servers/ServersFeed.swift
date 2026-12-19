import Observation
import VisorKit

@Observable
final class ServersFeed {
  private static let usual = ServerRanges.overview.first ?? "1h"

  var range = usual
  let fleet = Resource<ContainersOverview>()
  private let ranged = Resource<ServersOverview>()

  func systems(_ app: AppModel) -> Resource<ServersOverview> {
    range == Self.usual ? app.homeSources.serversRead : ranged
  }

  func overview(_ app: AppModel) -> ServersOverview? { systems(app).value ?? app.homeSources.servers }

  func beszel(_ app: AppModel) -> String? { overview(app)?.url ?? fleet.value?.url }

  func followSystems(_ app: AppModel) async {
    if range == Self.usual {
      await app.homeSources.followServers()

      return
    }

    let range = range

    await ranged.load(app.client) { try await $0.servers(range: range) }
    await ranged.poll(app.client, every: ServerText.poll) { try await $0.servers(range: range) }
  }

  func followFleet(_ app: AppModel) async {
    await loadFleet(app)
    await fleet.poll(app.client, every: ServerText.poll) { try await $0.containers() }
  }

  func loadSystems(_ app: AppModel) async {
    if range == Self.usual {
      await app.homeSources.loadServers()
    } else {
      await ranged.load(app.client) { try await $0.servers(range: range) }
    }
  }

  func loadFleet(_ app: AppModel) async { await fleet.load(app.client) { try await $0.containers() } }
}
