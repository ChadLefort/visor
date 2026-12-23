import SwiftUI
import VisorKit

struct RuntimePicker: View {
  @Binding var runtime: StartRuntime
  @State private var open = false
  @State private var keyed: StartRuntime?

  var body: some View {
    Button(runtime.title, systemImage: runtime.symbol) { open.toggle() }
      .buttonStyle(ToolbarButtonStyle())
      .help("Where the work runs")
      .anchoredPopover(isPresented: $open, arrowEdge: .bottom) {
        PopoverPanel(width: PopoverWidth.rich) {
          PopoverHeading(VmWords.shared.runsIn)

          ForEach(StartRuntime.allCases, id: \.self) { choice in
            PopoverRow(
              choice.title, detail: choice.detail, selected: choice == runtime,
              highlighted: keyed == choice
            ) {
              pick(choice)
            } lead: {
              Image(systemName: choice.symbol).font(.system(size: 14)).foregroundStyle(Palette.muted)
            }
          }
        }
        .popoverKeys(StartRuntime.allCases, highlighted: $keyed, choose: pick)
      }
  }

  private func pick(_ choice: StartRuntime) {
    runtime = choice
    open = false
  }
}
