import Foundation

public enum NeedsService {
  public static var needs: Query<Needs> {
    .get(
      QueryKey("needs"), VisorClient.path("/api/needs", ["timeZone": TimeZone.current.identifier]),
      fresh: Contract.shared.queryTiming.streamed.fresh)
  }
}
