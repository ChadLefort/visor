import SwiftUI
import VisorKit

struct RuntimeChoice: View {
  @Binding var runtime: WorkspaceRuntime?

  var body: some View {
    Menu {
      Picker("Runs in", selection: $runtime) {
        label(nil).tag(WorkspaceRuntime?.none)

        ForEach(WorkspaceRuntime.allCases, id: \.self) { label($0).tag(Optional($0)) }
      }
    } label: {
      label(runtime).font(.subheadline)
    }
  }

  private func label(_ runtime: WorkspaceRuntime?) -> some View {
    Label(WorkspaceRuntime.label(runtime), systemImage: symbol(runtime))
  }

  private func symbol(_ runtime: WorkspaceRuntime?) -> String {
    switch runtime {
    case nil: "folder"
    case .host: "laptopcomputer"
    case .vm: "server.rack"
    }
  }
}
