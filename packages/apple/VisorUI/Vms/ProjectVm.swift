import SwiftUI
import VisorKit

@Observable
final class ProjectVmModel {
  let project: Project
  private(set) var deleting = false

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
    deleting = true

    defer { deleting = false }

    let deleted: Void? = await app.attempt("Couldn't delete \(RunsIn.label(vm.folder))", VmsService.remove(vm.folder))

    if deleted != nil { await app.refresh() }

    return deleted != nil
  }
}

struct ProjectVmButtons: View {
  @Environment(AppModel.self) private var app
  let model: ProjectVmModel
  @Binding var chosen: String?
  @State private var confirming = false

  var body: some View {
    if let vm = model.vm(app) {
      let words = VmWords.shared.delete
      let deletion = VmDeletion(of: vm, for: model.project, in: app.dashboard)

      if vm.clone { BringBackButton(vm: vm) }

      Button(model.deleting ? words.pending : words.action, systemImage: "trash", role: .destructive) {
        confirming = true
      }
      .disabled(model.deleting)
      .confirmationDialog(deletion.title, isPresented: $confirming, titleVisibility: .visible) {
        Button(words.action, role: .destructive) {
          Task { if await model.delete(vm, app), chosen == vm.folder { chosen = nil } }
        }
      } message: {
        Text(deletion.lines.joined(separator: "\n\n"))
      }
    }
  }
}
