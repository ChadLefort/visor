import SwiftUI
import VisorKit

@Observable
final class ProjectVmModel {
  let project: Project
  var toast: Toast?

  init(_ project: Project) { self.project = project }

  private func usual(_ app: AppModel) -> Cached<RunsIn> {
    app.queries[VmsService.runsIn(folder: project.path, place: .directory, usual: project.vm)]
  }

  func watch(_ app: AppModel) async {
    async let choices: Void = usual(app).watch()
    async let vms: Void = app.queries[VmsService.list].watch()

    _ = await (choices, vms)
  }

  func choices(_ app: AppModel, saved: String?) -> [RunsIn.Choice] {
    usual(app).value?.choices(with: saved) ?? RunsIn(vm: nil, choices: []).choices(with: saved)
  }

  func vm(_ app: AppModel) -> Vm? {
    let vms = app.queries[VmsService.list].value ?? []

    return vms.first { $0.folder == project.vm } ?? vms.first { $0.folder == project.path }
  }

  func delete(_ vm: Vm, _ app: AppModel) async -> Bool {
    guard await app.perform(.remove, on: vm) else { return false }

    await app.refresh()

    return true
  }
}

struct ProjectVmButtons: View {
  @Environment(AppModel.self) private var app
  let model: ProjectVmModel
  @Binding var chosen: String?
  @State private var confirming: Vm?

  var body: some View {
    if let vm = model.vm(app) {
      let words = VmWords.shared.delete

      let work = app.work(on: vm)

      if vm.clone { BringBackButton(vm: vm) { model.toast = $0 }.disabled(work != nil) }

      Button(work == .remove ? words.pending : words.action, systemImage: "trash", role: .destructive) {
        confirming = vm
      }
      .disabled(work != nil)
      .task(id: vm.folder) { await app.queries[VmsService.blocked(vm.folder)].watch() }
      .confirmsDeletion(of: $confirming, from: model.project) { vm in
        Task { if await model.delete(vm, app), chosen == vm.folder { chosen = nil } }
      }
    }
  }
}
