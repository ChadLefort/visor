import SwiftUI
import VisorKit

struct RuntimePicker: View {
  @Binding var runtime: WorkspaceRuntime
  @State private var open = false
  @State private var keyed: WorkspaceRuntime?

  private static let choices: [(runtime: WorkspaceRuntime, title: String, detail: String, symbol: String)] = [
    (.host, "Host", "Runs on this Visor's computer", "laptopcomputer"),
    (.container, "Dev container", "Runs in the project's dev container", "shippingbox"),
  ]

  var body: some View {
    let chosen = Self.choices.first { $0.runtime == runtime } ?? Self.choices[0]

    Button(chosen.title, systemImage: chosen.symbol) { open.toggle() }
      .buttonStyle(ToolbarButtonStyle())
      .help("Where the work runs")
      .anchoredPopover(isPresented: $open, arrowEdge: .bottom) {
        PopoverPanel(width: PopoverWidth.rich) {
          PopoverHeading("Run on")

          ForEach(Self.choices, id: \.runtime) { choice in
            PopoverRow(
              choice.title, detail: choice.detail, selected: choice.runtime == runtime,
              highlighted: keyed == choice.runtime
            ) {
              pick(choice.runtime)
            } lead: {
              Image(systemName: choice.symbol).font(.system(size: 14)).foregroundStyle(Palette.muted)
            }
          }
        }
        .popoverKeys(Self.choices.map(\.runtime), highlighted: $keyed, choose: pick)
      }
  }

  private func pick(_ choice: WorkspaceRuntime) {
    runtime = choice
    open = false
  }
}
