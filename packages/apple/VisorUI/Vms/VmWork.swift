import VisorKit

struct VmPlace: Hashable {
  let host: String?
  let folder: String
}

extension AppModel {
  private func place(of vm: Vm) -> VmPlace { VmPlace(host: queries.client?.host, folder: vm.folder) }

  func work(on vm: Vm) -> VmAction? { vmWork[place(of: vm)] }

  @discardableResult
  func perform(_ action: VmAction, on vm: Vm, confirmed: Bool = false) async -> Bool {
    let place = place(of: vm)

    guard vmWork[place] == nil else { return false }

    vmWork[place] = action

    defer { vmWork[place] = nil }

    let failed = action.failed(vm)

    return switch action {
    case .start: await attempt(failed, VmsService.start(vm.folder)) != nil
    case .stop: await attempt(failed, VmsService.stop(vm.folder)) != nil
    case .restart: await attempt(failed, VmsService.restart(vm.folder)) != nil
    case .rebuild: await attempt(failed, VmsService.rebuild(vm.folder, confirmed: confirmed)) != nil
    case .remove: await attempt(failed, VmsService.remove(vm.folder)) != nil
    case .fetch: await attempt(failed, VmsService.fetch(vm.folder)) != nil
    }
  }
}
