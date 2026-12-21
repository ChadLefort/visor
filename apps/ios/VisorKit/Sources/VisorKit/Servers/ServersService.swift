import Foundation

public enum ServersService {
  public static let root = QueryKey("servers")

  public static func overview(range: String = ServerRanges.overview.first ?? "1h") -> Query<ServersOverview> {
    .get(
      root.appending("overview", range), VisorClient.path("/api/servers", ["range": range]),
      fresh: Contract.shared.queryTiming.servers.fresh,
      every: ServerText.poll)
  }

  public static let containers = Query<ContainersOverview>.get(
    root.appending("containers"), "/api/servers/containers", fresh: Contract.shared.queryTiming.servers.fresh,
    every: ServerText.poll)

  public static func server(_ id: String, range: String) -> Query<ServerDetail> {
    .get(
      root.appending("server", id, range), VisorClient.path("/api/servers/\(VisorClient.escape(id))", ["range": range]),
      fresh: Contract.shared.queryTiming.servers.fresh, every: ServerText.poll)
  }
}
