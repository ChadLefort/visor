import Foundation

public struct VmDeletion: Sendable, Equatable {
  public let title: String
  public let lines: [String]

  public init(of vm: Vm, for project: Project, in dashboard: Dashboard?) {
    let words = VmWords.shared.delete
    let label = RunsIn.label(vm.folder)
    let chats = (dashboard?.conversations ?? []).filter { $0.vm == vm.folder && $0.worksInVm }.map { "“\($0.summary)”" }
    let others = (dashboard?.projects ?? [])
      .filter { $0.path != project.path && ($0.vm == vm.folder || !vm.clone && vm.holds($0.path)) }
      .map(\.name)

    title = words.title.replacing("{label}", with: label)
    lines = [
      words.chats.replacing("{name}", with: vm.name),
      chats.isEmpty ? nil : words.listed.replacing("{chats}", with: Self.list(chats)),
      others.isEmpty
        ? nil
        : words.shared.replacing("{folder}", with: vm.folder).replacing("{projects}", with: Self.list(others)),
      vm.clone ? words.copy : words.mounted,
    ].compactMap { $0 }
  }

  private static func list(_ items: [String]) -> String {
    items.formatted(.list(type: .and).locale(Locale(identifier: "en_US")))
  }
}
