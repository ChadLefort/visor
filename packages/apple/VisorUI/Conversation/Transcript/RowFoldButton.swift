import SwiftUI

struct RowFoldButton<Label: View>: View {
  @Environment(TranscriptRowState.self) private var rows
  @Environment(\.accessibilityReduceMotion) private var still
  @Environment(\.rowChange) private var change
  let key: String
  @ViewBuilder let label: Label

  var body: some View {
    Button {
      if let change, !still {
        change { rows.toggle(key) }
      } else {
        withAnimation(Motion.unfold(still: still)) { rows.toggle(key) }
      }
    } label: {
      label.contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityValue(rows.isOpen(key) ? "Expanded" : "Collapsed")
  }
}
