import Foundation

public struct InstanceNames {
  private static let key = "instanceNames"
  private let defaults: UserDefaults

  public init(_ defaults: UserDefaults = .standard) { self.defaults = defaults }

  public func keep(_ link: LinkView, from server: Server) {
    names[server.origin.absoluteString] = link.members.first { $0.url == link.selfURL }?.name
  }

  public func startCaption(for server: Server?) -> String {
    guard let server, !server.isLoopback else { return "Starting Visor" }

    return "Connecting to \(names[server.origin.absoluteString] ?? server.origin.host() ?? "Visor")"
  }

  private var names: [String: String] {
    get { defaults.dictionary(forKey: Self.key) as? [String: String] ?? [:] }
    nonmutating set { defaults.set(newValue, forKey: Self.key) }
  }
}
