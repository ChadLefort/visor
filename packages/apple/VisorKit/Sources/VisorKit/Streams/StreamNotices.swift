import Foundation

struct QueryRoots: Decodable, Sendable {
  let settings: [String]
  let extensionPairings: [String]
  let linkedNow: [String]
}

struct StreamNotice: Decodable, Sendable {
  let event: String
  let key: [String]
}

public enum LinkNotice: Sendable {
  case group
  case now

  public init?(_ event: String) {
    let contract = Contract.shared
    let keys = contract.dashboardNotices.filter { $0.event == event }.map(\.key)

    if keys.contains(contract.queryRoots.settings) {
      self = .group
    } else if keys.contains(contract.queryRoots.linkedNow) {
      self = .now
    } else {
      return nil
    }
  }
}

extension QueryStore {
  public func noticed(_ event: String) {
    for notice in Contract.shared.dashboardNotices where notice.event == event { invalidate(QueryKey(notice.key)) }
  }
}
