import SwiftUI
import VisorKit

extension View {
  func confirmsDeletion(of vm: Binding<Vm?>, from project: Project? = nil, delete: @escaping (Vm) -> Void) -> some View
  {
    modifier(VmDeletionPrompt(vm: vm, project: project, delete: delete))
  }
}

extension AppModel {
  func deletion(of vm: Vm, from project: Project? = nil) -> VmDeletion {
    VmDeletion(of: vm, for: project ?? self.project(at: vm.folder), in: dashboard)
  }
}

private struct VmDeletionPrompt: ViewModifier {
  @Environment(AppModel.self) private var app
  @Binding var vm: Vm?
  let project: Project?
  let delete: (Vm) -> Void

  func body(content: Content) -> some View {
    let action = VmWords.shared.delete.action

    content.confirmationDialog(
      vm.map { app.deletion(of: $0, from: project).title } ?? action,
      isPresented: Binding(get: { vm != nil }, set: { if !$0 { vm = nil } }),
      titleVisibility: .visible, presenting: vm
    ) { vm in
      Button(action, role: .destructive) { delete(vm) }
    } message: { vm in
      Text(app.deletion(of: vm, from: project).lines.joined(separator: "\n\n"))
    }
  }
}
