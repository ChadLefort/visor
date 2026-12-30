import Foundation

public enum VmsService {
  public static let root = QueryKey("vms")

  public static let tools = Query<VmTools>.get(
    root.appending("tools"), VisorClient.toolsPath, fresh: Contract.shared.queryTiming.installedTools.fresh)

  public static let list = Query<[Vm]>.get(
    root.appending("list"), "/api/vms", fresh: Contract.shared.queryTiming.servers.fresh)

  public static func act(_ action: VmAction, on folder: String, confirmed: Bool = false) -> Mutation<Void> {
    nonisolated struct Body: Encodable {
      let folder: String
      let confirmed: Bool?
    }

    let timeout =
      switch action {
      case .rebuild: VisorClient.outlasting(Contract.shared.vms.limitsMs.rebuild)
      case .remove: VisorClient.removalTimeout
      case .start, .stop, .restart, .fetch: VisorClient.vmTimeout
      }

    return Mutation {
      try await $0.send(
        "/api/vms/\(action.rawValue)", Body(folder: folder, confirmed: confirmed ? true : nil), timeout: timeout)
    }
    .invalidating(root)
  }

  public static func bringBack(_ folder: String) -> Mutation<VmBroughtBack> {
    Mutation { try await $0.post("/api/vms/bring-back", ["folder": folder], as: VmBroughtBack.self, timeout: 300) }
  }
}

extension VisorClient {
  static func outlasting(_ serverMs: Double) -> TimeInterval { serverMs / 1000 + 300 }

  static var vmTimeout: TimeInterval { outlasting(Contract.shared.vms.limitsMs.usual) }

  static var removalTimeout: TimeInterval { outlasting(Contract.shared.vms.limitsMs.remove) }
}
