import Foundation

struct QueryRoots: Decodable, Sendable {
  let settings: [String]
  let extensionPairings: [String]
}

struct StreamNotice: Decodable, Sendable {
  let event: String
  let key: [String]
}

extension QueryStore {
  public func noticed(_ event: String) {
    for notice in Contract.shared.dashboardNotices where notice.event == event { invalidate(QueryKey(notice.key)) }
  }
}
