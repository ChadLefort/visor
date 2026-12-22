import Foundation

public enum VmsService {
  public static let root = QueryKey("vms")

  public static let available: Query<Bool> = {
    nonisolated struct Tools: Decodable { let vm: Bool? }

    return .get(
      root.appending("available"), "/api/tools", as: Tools.self,
      fresh: Contract.shared.queryTiming.installedTools.fresh
    ) {
      $0.vm != false
    }
  }()

  public static let list = Query<[Vm]>.get(
    root.appending("list"), "/api/vms", fresh: Contract.shared.queryTiming.servers.fresh)

  public static func create(name: String, network: VmNetwork = .allowlist) -> Mutation<Vm> {
    Mutation {
      try await $0.post("/api/vms", ["name": name, "network": network.rawValue], as: Vm.self)
    }
    .invalidating(root)
  }

  public static func start(_ folder: String) -> Mutation<Vm> {
    Mutation {
      try await $0.post("/api/vms/\(VmAction.start.rawValue)", ["folder": folder], as: Vm.self)
    }
    .invalidating(root)
  }

  public static func stop(_ folder: String) -> Mutation<Bool> {
    nonisolated struct Stopped: Decodable { let stopped: Bool }

    return Mutation {
      try await $0.post("/api/vms/\(VmAction.stop.rawValue)", ["folder": folder], as: Stopped.self).stopped
    }
    .invalidating(root)
  }

  public static func restart(_ folder: String) -> Mutation<Vm> {
    Mutation {
      try await $0.post("/api/vms/\(VmAction.restart.rawValue)", ["folder": folder], as: Vm.self)
    }
    .invalidating(root)
  }

  public static func rebuild(_ folder: String) -> Mutation<Vm> {
    Mutation {
      try await $0.post("/api/vms/\(VmAction.rebuild.rawValue)", ["folder": folder], as: Vm.self)
    }
    .invalidating(root)
  }

  public static func remove(_ folder: String) -> Mutation<Void> {
    Mutation {
      try await $0.send("/api/vms/\(VmAction.remove.rawValue)", ["folder": folder])
    }
    .invalidating(root)
  }

  public static func fetch(_ folder: String) -> Mutation<VmFetchResult> {
    Mutation {
      try await $0.post("/api/vms/\(VmAction.fetch.rawValue)", ["folder": folder], as: VmFetchResult.self)
    }
    .invalidating(root)
  }

  public static func desktop(_ folder: String) -> Mutation<VmDesktop> {
    Mutation {
      try await $0.post("/api/vms/desktop", ["folder": folder], as: VmDesktop.self, timeout: 300)
    }
  }
}
