public enum VmState: Sendable, Hashable, OpenEnum {
  case stopped
  case step(String)

  public init?(rawValue: String) { self = rawValue == "stopped" ? .stopped : .step(rawValue) }

  public init(unknown: String) { self = .step(unknown) }

  public var rawValue: String {
    switch self {
    case .stopped: "stopped"
    case .step(let step): step
    }
  }

  public var words: String? { Contract.shared.vms.setup[rawValue] }
}

public struct VmModels {
  public static func offered(_ models: [ModelOption], inVm: Bool) -> [ModelOption] {
    models.filter { refusal(ModelReference($0), listed: $0, inVm: inVm) == nil }
  }

  public static func refusal(_ chosen: ModelReference?, listed: ModelOption?, inVm: Bool) -> String? {
    guard inVm, let chosen else { return nil }

    let vms = Contract.shared.vms

    if vms.refusedProviders.contains(chosen.provider) { return vms.refusedModel }

    return listed?.notInVm == true ? vms.refusedPackageModel : nil
  }
}
