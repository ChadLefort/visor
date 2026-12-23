public struct TicketRunsIn: Sendable, Hashable, Identifiable {
  public let id: String
  public let runtime: WorkspaceRuntime
  public let vm: String?
  public let label: String
  public let description: String

  static func choices(repository: String?, vm: String?, among vms: [Vm]) -> [Self] {
    let words = VmWords.shared
    var folders: [(folder: String, description: String)] =
      vms
      .filter { known in !known.clone && repository.map { known.holds($0) } == true }
      .map { ($0.folder, words.mounted.replacing("{folder}", with: $0.folder)) }

    if let vm, !folders.contains(where: { $0.folder == vm }) { folders.append((vm, vm)) }

    return [
      Self(
        id: WorkspaceRuntime.host.rawValue, runtime: .host, vm: nil, label: WorkspaceRuntime.host.title,
        description: WorkspaceRuntime.host.detail),
      Self(
        id: WorkspaceRuntime.vm.rawValue, runtime: .vm, vm: nil, label: words.own.label,
        description: words.own.description),
    ]
      + folders.map {
        Self(id: $0.folder, runtime: .vm, vm: $0.folder, label: RunsIn.label($0.folder), description: $0.description)
      }
  }
}

extension Ticket {
  public var runtime: WorkspaceRuntime { runsInVm ? .vm : .host }
  public var runsInId: String { vm ?? runtime.rawValue }
  public var runsInLabel: String { vm.map(RunsIn.label) ?? runtime.title }
  public var canChangeRuntime: Bool { isChat && workspace == nil && starting == nil }

  public func runsInChoices(among vms: [Vm]) -> [TicketRunsIn] {
    TicketRunsIn.choices(repository: repository, vm: vm, among: vms)
  }

  public var worksInVm: Bool { workspace?.hasPrefix(Contract.shared.vms.filesIn) == true }
  public var workingVm: String? { worksInVm ? vm ?? Contract.shared.vms.fresh : nil }
  public var shownWorkspace: String? { workspace.map(RunsIn.shown) }
}

extension LinkView {
  public func mentioned(inVm vm: String?) -> [LinkMember] { vm.map { forVms[$0] ?? [] } ?? others + vms }
}

extension Vm {
  func holds(_ path: String) -> Bool { path == folder || path.hasPrefix(folder + "/") }
}
