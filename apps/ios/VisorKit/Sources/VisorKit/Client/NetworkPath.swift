import Network

public struct NetworkPath: Sendable, Equatable {
  public let online: Bool
  /// The interfaces' names, like en0 for Wi-Fi or a VPN's utun.
  public let interfaces: Set<String>

  public init(online: Bool, interfaces: Set<String>) {
    self.online = online
    self.interfaces = interfaces
  }

  public init(_ path: NWPath) {
    self.init(online: path.status == .satisfied, interfaces: Set(path.availableInterfaces.map(\.name)))
  }

  public func wakes(from old: NetworkPath?) -> Bool {
    guard online, let old else { return false }

    return !old.online || old.interfaces != interfaces
  }
}
