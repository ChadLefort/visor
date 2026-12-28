import SwiftUI
import VisorKit

extension View {
  func confirmsRebuild(of vm: Binding<Vm?>, rebuild: @escaping (Vm) -> Void) -> some View {
    let words = vm.wrappedValue.map(VmRebuild.init)

    return confirmationDialog(
      words?.question?.title ?? "",
      isPresented: Binding(get: { vm.wrappedValue != nil }, set: { if !$0 { vm.wrappedValue = nil } }),
      titleVisibility: .visible, presenting: vm.wrappedValue
    ) { vm in
      Button(VmRebuild(of: vm).action, role: .destructive) { rebuild(vm) }
    } message: { vm in
      Text(VmRebuild(of: vm).question?.lines.joined(separator: "\n\n") ?? "")
    }
  }
}
