import SwiftUI
import VisorKit

struct RuntimeChoice: View {
  @Binding var runtime: WorkspaceRuntime?

  var body: some View {
    Menu {
      Picker("Workspace runtime", selection: $runtime) {
        label(nil).tag(WorkspaceRuntime?.none)

        ForEach(WorkspaceRuntime.allCases, id: \.self) { label($0).tag(Optional($0)) }
      }
    } label: {
      label(runtime).font(.subheadline)
    }
  }

  private func label(_ runtime: WorkspaceRuntime?) -> some View {
    switch runtime {
    case nil: Label("Project default", systemImage: "folder")
    case .host: Label("Host", systemImage: "laptopcomputer")
    case .container: Label("Dev container", systemImage: "shippingbox")
    case .vm: Label("VM", systemImage: "server.rack")
    }
  }
}
