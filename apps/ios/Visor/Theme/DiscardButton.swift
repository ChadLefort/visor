import SwiftUI

struct DiscardButton<Label: View>: View {
  @Environment(\.dismiss) private var dismiss
  let changed: Bool
  @ViewBuilder let label: Label
  @State private var asking = false

  var body: some View {
    Button(role: .cancel) {
      if changed { asking = true } else { dismiss() }
    } label: {
      label
    }
    .confirmationDialog("Discard your changes?", isPresented: $asking, titleVisibility: .visible) {
      Button("Discard changes", role: .destructive) { dismiss() }
    }
  }
}
