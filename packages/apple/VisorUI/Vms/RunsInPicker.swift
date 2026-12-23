import SwiftUI
import VisorKit

struct RunsInPicker: View {
  @Environment(\.dismiss) private var dismiss
  let choices: [RunsIn.Choice]
  let selected: String?
  let pick: (RunsIn.Pick) -> Void

  #if os(macOS)
    @State private var keyed: RunsIn.Choice?

    var body: some View {
      PopoverPanel(width: PopoverWidth.rich) {
        PopoverHeading(VmWords.shared.runsIn)

        ForEach(choices) { choice in
          PopoverRow(
            choice.label, detail: choice.description, selected: choice.vm == selected, highlighted: choice == keyed
          ) {
            choose(choice)
          } lead: {
            Image(systemName: choice.symbol).foregroundStyle(Palette.muted)
          }
        }
      }
      .popoverKeys(choices, highlighted: $keyed, choose: choose)
      .onAppear { keyed = choices.first { $0.vm == selected } }
    }
  #else
    var body: some View {
      NavigationStack {
        List {
          ForEach(choices) { choice in
            Button {
              choose(choice)
            } label: {
              HStack(spacing: 12) {
                Image(systemName: choice.symbol).foregroundStyle(Palette.muted).frame(width: 24)
                  .accessibilityHidden(true)

                VStack(alignment: .leading, spacing: 2) {
                  Text(choice.label).foregroundStyle(Palette.text)

                  if let about = choice.description { Text(about).font(.caption).foregroundStyle(Palette.dim) }
                }

                Spacer()

                if choice.vm == selected {
                  Image(systemName: "checkmark").foregroundStyle(Palette.accent).accessibilityHidden(true)
                }
              }
            }
            .accessibilityAddTraits(choice.vm == selected ? .isSelected : [])
          }
          .listRowBackground(Palette.panel)
        }
        .scrollContentBackground(.hidden)
        .navigationTitle(VmWords.shared.runsIn)
        .inlineBarTitle()
      }
      .drawer()
    }
  #endif

  private func choose(_ choice: RunsIn.Choice) {
    pick(RunsIn.Pick(choice.vm))
    dismiss()
  }
}

struct VmMark: View {
  let vm: String?

  var body: some View {
    if let vm {
      let about = "\(VmWords.shared.runsIn) \(RunsIn.label(vm))"

      Image(systemName: WorkspaceRuntime.vm.symbol)
        .font(.system(size: 11))
        .foregroundStyle(Palette.muted)
        .accessibilityLabel(about)
        .help(about)
    }
  }
}
