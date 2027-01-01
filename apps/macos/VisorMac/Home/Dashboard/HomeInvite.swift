import SwiftUI
import VisorKit

struct HomeInvite: View {
  let customize: () -> Void
  let close: () -> Void

  var body: some View {
    HStack(spacing: 0) {
      Button("Add cards", systemImage: "plus", action: customize)
        .labelStyle(.titleAndIcon)
        .buttonStyle(BarButtonStyle(width: nil))
        .hint("Show your calendar, todos or running work here")

      Button("Don't show this again", systemImage: "xmark", action: close)
        .buttonStyle(BarButtonStyle(width: BarButtonStyle.height))
        .foregroundStyle(Palette.muted)
        .hint("Don't show this again")
    }
    .pageToolGroup()
  }
}
