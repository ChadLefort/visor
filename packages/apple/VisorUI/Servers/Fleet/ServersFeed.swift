import Observation
import VisorKit

@Observable
final class ServersFeed {
  private static let usual = ServerRanges.overview.first ?? "1h"

  var range = usual

  func fleet(_ app: AppModel) -> Cached<ContainersOverview> { app.queries[ServersService.containers] }

  func systems(_ app: AppModel) -> Cached<ServersOverview> { app.queries[ServersService.overview(range: range)] }

  func overview(_ app: AppModel) -> ServersOverview? { systems(app).value }

  func beszel(_ app: AppModel) -> String? { overview(app)?.url ?? fleet(app).value?.url }

  func followSystems(_ app: AppModel, in window: WindowVisibility = .always) async {
    await systems(app).watch(seen: window.seen)
  }

  func followFleet(_ app: AppModel, in window: WindowVisibility = .always) async {
    await fleet(app).watch(seen: window.seen)
  }

  func loadSystems(_ app: AppModel) async { await systems(app).refresh() }

  func loadFleet(_ app: AppModel) async { await fleet(app).refresh() }
}
