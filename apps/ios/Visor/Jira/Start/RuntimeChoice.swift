import SwiftUI
import VisorKit

struct RuntimeChoice: View {
  @Binding var runtime: WorkspaceRuntime?

  var body: some View {
    Menu {
      Picker("Workspace runtime", selection: $runtime) {
        ForEach(WorkspaceRuntime.allCases, id: \.self) { choice in
          Label(choice.title, systemImage: choice.symbol).tag(choice)
        }
      }
    } label: {
      Label(runtime.title, systemImage: runtime.symbol).font(.subheadline)
    }
  }
}
