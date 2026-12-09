import SwiftUI
import VisorKit

struct RuntimeChoice: View {
  @Binding var runtime: WorkspaceRuntime

  var body: some View {
    Menu {
      Picker("Workspace runtime", selection: $runtime) {
        Label("Host", systemImage: "laptopcomputer").tag(WorkspaceRuntime.host)
        Label("Dev container", systemImage: "shippingbox").tag(WorkspaceRuntime.container)
      }
    } label: {
      Label(
        runtime == .host ? "Host" : "Dev container",
        systemImage: runtime == .host ? "laptopcomputer" : "shippingbox"
      )
      .font(.subheadline)
    }
  }
}
