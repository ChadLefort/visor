import SwiftUI

struct SettingsAction<Buttons: View>: View {
  let title: String
  var detail: String?
  var value: String?
  @ViewBuilder let buttons: Buttons

  var body: some View {
    LabeledContent {
      HStack(spacing: Space.sm) {
        if let value { Text(value).foregroundStyle(Palette.muted) }

        buttons
      }
      .buttonStyle(BoardButtonStyle())
    } label: {
      Text(title)

      if let detail { Text(detail) }
    }
  }
}
