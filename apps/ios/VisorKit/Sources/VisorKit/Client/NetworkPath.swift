import Network

/// The phone's network, as far as reaching Visor goes: whether there is one, and which interfaces
/// it runs over, a VPN's tunnel among them.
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

  /// Whether streams waiting to retry should try at once: the phone came back online, or moved to
  /// another way out, like a VPN connecting or Wi-Fi giving way to cellular. The first reading
  /// changes nothing.
  public func wakes(from old: NetworkPath?) -> Bool {
    guard online, let old else { return false }

    return !old.online || old.interfaces != interfaces
  }
}
