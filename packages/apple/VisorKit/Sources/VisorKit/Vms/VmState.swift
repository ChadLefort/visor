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
  public static var refusal: String { Contract.shared.vms.refusedModel }

  public static func offered(_ models: [ModelOption], inVm: Bool) -> [ModelOption] {
    inVm ? models.filter { $0.notInVm != true && !refuses($0.provider, inVm: true) } : models
  }

  public static func refuses(_ provider: String?, inVm: Bool) -> Bool {
    guard inVm, let provider else { return false }

    return Contract.shared.vms.refusedProviders.contains(provider)
  }
}
