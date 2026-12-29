import Foundation

public enum VmsService {
  public static let root = QueryKey("vms")

  public static let tools = Query<VmTools>.get(
    root.appending("tools"), VisorClient.toolsPath, fresh: Contract.shared.queryTiming.installedTools.fresh)

  public static let list = Query<[Vm]>.get(
    root.appending("list"), "/api/vms", fresh: Contract.shared.queryTiming.servers.fresh)

  public static func start(_ folder: String) -> Mutation<Vm> {
    Mutation {
      try await $0.post(
        "/api/vms/\(VmAction.start.rawValue)", ["folder": folder], as: Vm.self, timeout: VisorClient.vmTimeout)
    }
    .invalidating(root)
  }

  public static func stop(_ folder: String) -> Mutation<Bool> {
    nonisolated struct Stopped: Decodable { let stopped: Bool }

    return Mutation {
      try await $0.post(
        "/api/vms/\(VmAction.stop.rawValue)", ["folder": folder], as: Stopped.self, timeout: VisorClient.vmTimeout
      ).stopped
    }
    .invalidating(root)
  }

  public static func restart(_ folder: String) -> Mutation<Vm> {
    Mutation {
      try await $0.post(
        "/api/vms/\(VmAction.restart.rawValue)", ["folder": folder], as: Vm.self, timeout: VisorClient.vmTimeout)
    }
    .invalidating(root)
  }

  public static func rebuild(_ folder: String, confirmed: Bool) -> Mutation<Vm> {
    nonisolated struct Rebuild: Encodable {
      let folder: String
      let confirmed: Bool?
    }

    return Mutation {
      try await $0.post(
        "/api/vms/\(VmAction.rebuild.rawValue)", Rebuild(folder: folder, confirmed: confirmed ? true : nil),
        as: Vm.self, timeout: VisorClient.outlasting(Contract.shared.vms.limitsMs.rebuild))
    }
    .invalidating(root)
  }

  public static func remove(_ folder: String) -> Mutation<Void> {
    Mutation {
      try await $0.send(
        "/api/vms/\(VmAction.remove.rawValue)", ["folder": folder],
        timeout: VisorClient.removalTimeout)
    }
    .invalidating(root)
  }

  public static func fetch(_ folder: String) -> Mutation<VmFetchResult> {
    Mutation {
      try await $0.post(
        "/api/vms/\(VmAction.fetch.rawValue)", ["folder": folder], as: VmFetchResult.self,
        timeout: VisorClient.vmTimeout)
    }
    .invalidating(root)
  }

  public static func bringBack(_ folder: String) -> Mutation<VmBroughtBack> {
    Mutation { try await $0.post("/api/vms/bring-back", ["folder": folder], as: VmBroughtBack.self, timeout: 300) }
  }

  public static func desktop(_ folder: String) -> Mutation<VmDesktop> {
    Mutation {
      try await $0.post("/api/vms/desktop", ["folder": folder], as: VmDesktop.self, timeout: 300)
    }
  }
}

extension VisorClient {
  static func outlasting(_ serverMs: Double) -> TimeInterval { serverMs / 1000 + 300 }

  static var vmTimeout: TimeInterval { outlasting(Contract.shared.vms.limitsMs.usual) }

  static var removalTimeout: TimeInterval { outlasting(Contract.shared.vms.limitsMs.remove) }
}
