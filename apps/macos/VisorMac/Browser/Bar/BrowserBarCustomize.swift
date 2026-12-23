import SwiftUI
import VisorKit

struct BrowserBarCustomize: View {
  var body: some View {
    let bar = BrowserBarChoices.shared

    PopoverPanel(width: PopoverWidth.rich) {
      VStack(alignment: .leading, spacing: Space.sm) {
        VStack(alignment: .leading, spacing: 2) {
          Text("Customize toolbar").font(.system(size: 16, weight: .semibold)).foregroundStyle(Palette.text)
            .accessibilityAddTraits(.isHeader)
          Text("Hidden extensions go in the extensions menu, and hidden buttons in More.")
            .font(.system(size: 13)).foregroundStyle(Palette.muted).fixedSize(horizontal: false, vertical: true)
        }

        SwitchRows(rows: bar.choices.arranged(BrowserBarItem.all).map(\.row)) { id, on in
          DeskMotion.panel { bar.choices.turn(id, on: on) }
        } arrange: { ids in
          DeskMotion.panel { bar.choices.arrange(ids) }
        }

        Button("Reset") { DeskMotion.panel { bar.choices = BarChoices() } }
          .buttonStyle(BoardButtonStyle())
          .disabled(bar.choices == BarChoices())
      }
      .padding(Space.md)
    }
  }
}
