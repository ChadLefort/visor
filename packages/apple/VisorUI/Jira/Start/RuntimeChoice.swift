import SwiftUI
import VisorKit

struct RuntimeChoice: View {
  @Environment(AppModel.self) private var app
  @Binding var runtime: StartRuntime

  var body: some View {
    Menu {
      Picker(VmWords.shared.runsIn, selection: $runtime) {
        ForEach(StartRuntime.offered(app.queries[VmsService.tools].value), id: \.self) { choice in
          Label(choice.title, systemImage: choice.symbol).tag(choice)
        }
      }
    } label: {
      Label(runtime.title, systemImage: runtime.symbol).font(.subheadline)
    }
    .task { await app.queries[VmsService.tools].load() }
  }
}
