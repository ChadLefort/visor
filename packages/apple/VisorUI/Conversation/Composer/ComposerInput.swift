import SwiftUI
import VisorKit

struct ComposerInput: View {
  @Environment(AppModel.self) private var app
  @Environment(\.paneColumn) private var paneColumn
  let placeholder: String
  let write: () -> Void
  let dictate: () -> Void

  var body: some View {
    HStack(spacing: 10) {
      field

      if !paneColumn {
        Button {
          app.openMascot()
        } label: {
          MascotMark().frame(width: 26).frame(width: 48, height: 48).contentShape(.circle)
        }
        .foregroundStyle(Palette.accent)
        .controlGlass(in: .circle)
        .accessibilityLabel("Ask Visor")
      }
    }
  }

  private var field: some View {
    HStack(spacing: 4) {
      Button(action: write) {
        Text(placeholder)
          .foregroundStyle(Palette.dim)
          .lineLimit(1)
          .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
          .padding(.leading, 18)
          .contentShape(.rect)
      }
      .accessibilityLabel("Write a message")
      .accessibilityIdentifier("composer-field")

      Button(action: dictate) {
        ComposerGlyph.symbol("mic").frame(width: 46, height: 48).contentShape(.rect)
      }
      .foregroundStyle(Palette.text)
      .accessibilityLabel("Dictate")
    }
    .padding(.trailing, 4)
    .controlGlass(in: .capsule)
  }
}
