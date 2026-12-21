import Foundation

public enum CapabilitiesService {
  public static let capabilities = Query<Capabilities>.get(
    QueryKey("capabilities"), "/api/capabilities", fresh: Contract.shared.queryTiming.lookups.fresh, saved: false)
}
