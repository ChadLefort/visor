import Foundation

public struct RexHost: Decodable, Sendable, Equatable, Identifiable {
  public let id: String
  public let name: String
  public let icon: String?
  public let color: String
  public let key: String
  public let rex: RexSessions?
  public let problem: String?

  public static func list(_ client: VisorClient) async throws -> [RexHost] {
    nonisolated struct Hosts: Decodable { let hosts: [RexHost] }

    do {
      return try await client.get("/api/rex/hosts", as: Hosts.self).hosts
    } catch let error as VisorError where error.status == 404 {
      return []
    }
  }

  public static func merged<Via>(
    _ lists: [(via: Via, hosts: [RexHost])], besides visors: Set<String>
  )
    -> [(via: Via, host: RexHost)]
  {
    var merged: [(via: Via, host: RexHost, list: Int)] = []

    for (index, list) in lists.enumerated() {
      for host in list.hosts where !(host.rex?.hostId.map(visors.contains) ?? false) {
        guard let same = merged.firstIndex(where: { $0.list != index && $0.host.isSameMachine(as: host) }) else {
          merged.append((list.via, host, index))
          continue
        }

        if merged[same].host.rex == nil, host.rex != nil { merged[same] = (list.via, host, index) }
      }
    }

    return merged.map { ($0.via, $0.host) }
  }

  private func isSameMachine(as other: RexHost) -> Bool {
    key == other.key || (rex?.hostId != nil && rex?.hostId == other.rex?.hostId)
  }
}
