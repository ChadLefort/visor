public struct BlockedHost: Codable, Sendable, Hashable, Identifiable {
  public let host: String
  public let port: Int

  public var id: String { "\(host):\(port)" }

  public func words(_ text: KeyPath<VmWords.Blocked, String>) -> String {
    VmWords.shared.blocked[keyPath: text].replacing("{host}", with: id)
  }
}

extension VmsService {
  public nonisolated struct Blocked: Decodable, Sendable {
    public let hosts: [BlockedHost]
  }

  public static func blocked(_ folder: String) -> Query<Blocked> {
    .get(
      root.appending("blocked", folder), VisorClient.path("/api/vms/blocked", ["folder": folder]),
      fresh: Contract.shared.queryTiming.servers.fresh)
  }

  public static func allow(_ host: BlockedHost, in folder: String) -> Mutation<Void> {
    Mutation {
      try await $0.send(
        "/api/vms/allow",
        ["folder": JSONValue.string(folder), "host": .string(host.host), "port": .number(Double(host.port))],
        timeout: VisorClient.vmTimeout)
    }
    .invalidating(blocked(folder).key)
  }
}
