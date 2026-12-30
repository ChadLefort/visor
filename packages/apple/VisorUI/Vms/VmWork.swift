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

    return await attempt(action.failed(vm), VmsService.act(action, on: vm.folder, confirmed: confirmed)) != nil
  }
}
