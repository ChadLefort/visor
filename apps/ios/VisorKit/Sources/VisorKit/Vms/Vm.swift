import Foundation

public enum VmNetwork: String, Sendable, CaseIterable, Codable {
  case internet, allowlist, none

  public var label: String {
    switch self {
    case .internet: "Internet"
    case .allowlist: "Allowlist"
    case .none: "No network"
    }
  }
}

public enum VmAction: String, Sendable, CaseIterable {
  case start, stop, restart, rebuild, remove, fetch
}

public struct Vm: Decodable, Sendable, Hashable, Identifiable {
  public let name: String
  public let folder: String
  public let running: Bool
  public let clone: Bool
  public let network: String
  public let image: String

  public var id: String { folder }

  public var folderName: String {
    let last = folder.split(separator: "/").last
    return last.map(String.init) ?? folder
  }

  public var networkTier: VmNetwork? { VmNetwork(rawValue: network) }

  public var networkLabel: String {
    networkTier?.label ?? (network.isEmpty ? "Default" : network)
  }

  public var shortImage: String { ServerText.shortImage(image) }
}

public struct VmFetchResult: Decodable, Sendable, Hashable {
  public struct Repo: Decodable, Sendable, Hashable {
    public let path: String
    public let remote: String
    public let branches: [String]
  }

  public struct Branch: Decodable, Sendable, Hashable, Identifiable {
    public let name: String
    public let repos: [String]

    public var id: String { name }
  }

  public let repos: [Repo]
  public let branches: [Branch]
}
