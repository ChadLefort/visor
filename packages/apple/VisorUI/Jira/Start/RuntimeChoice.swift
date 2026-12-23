import SwiftUI
import VisorKit

struct RuntimeChoice: View {
  @Binding var runtime: StartRuntime

  var body: some View {
    Menu {
      Picker(VmWords.shared.runsIn, selection: $runtime) {
        ForEach(StartRuntime.allCases, id: \.self) { choice in
          Label(choice.title, systemImage: choice.symbol).tag(choice)
        }
      }
    } label: {
      Label(runtime.title, systemImage: runtime.symbol).font(.subheadline)
    }
  }
}
