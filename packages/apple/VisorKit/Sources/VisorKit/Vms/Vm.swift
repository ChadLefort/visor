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

  public func pending(_ vm: Vm) -> String {
    let words = VmWords.shared

    return switch self {
    case .start: "Starting…"
    case .stop: "Stopping…"
    case .restart: "Restarting…"
    case .rebuild: vm.clone ? words.updateTools.pending : words.rebuild.pending
    case .remove: words.delete.pending
    case .fetch: "Fetching…"
    }
  }

  public func failed(_ vm: Vm) -> String {
    let words = VmWords.shared

    return switch self {
    case .start: "Couldn't start \(vm.label)"
    case .stop: "Couldn't stop \(vm.label)"
    case .restart: "Couldn't restart \(vm.label)"
    case .rebuild:
      (vm.clone ? words.updateTools.failed : words.rebuild.failed).replacing("{label}", with: vm.label)
    case .remove: "Couldn't delete \(vm.label)"
    case .fetch: "Couldn't fetch from \(vm.label)"
    }
  }
}

public struct Vm: Decodable, Sendable, Hashable, Identifiable {
  public let name: String
  public let folder: String
  public let running: Bool
  public let clone: Bool
  public let network: String
  public let image: String

  public init(name: String, folder: String, running: Bool, clone: Bool, network: String, image: String) {
    self.name = name
    self.folder = folder
    self.running = running
    self.clone = clone
    self.network = network
    self.image = image
  }

  public var id: String { folder }

  public var label: String { RunsIn.label(folder) }

  public var folderName: String {
    let last = folder.split(separator: "/").last
    return last.map(String.init) ?? folder
  }

  public var networkTier: VmNetwork? { VmNetwork(rawValue: network) }

  public var networkLabel: String {
    networkTier?.label ?? (network.isEmpty ? "Default" : network)
  }

  public var shortImage: String { ServerText.shortImage(image) }

  func holds(_ path: String) -> Bool { path == folder || path.hasPrefix(folder + "/") }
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

public struct VmBroughtBack: Decodable, Sendable, Hashable {
  public let message: String
  public let detail: String?
}

extension [Vm] {
  public var summary: String {
    isEmpty ? "No VMs" : "\(count) \(count == 1 ? "VM" : "VMs") · \(count(where: \.running)) running"
  }

  public func matching(_ query: String) -> [Vm] {
    let needle = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

    return needle.isEmpty
      ? self
      : filter { vm in
        [vm.name, vm.folder, vm.image, vm.networkLabel].contains { $0.lowercased().contains(needle) }
      }
  }
}
