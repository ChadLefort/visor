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
    .discardQuestion($asking)
  }
}

extension View {
  func keepsChanges(_ changed: Bool, saving: Bool = false) -> some View {
    modifier(KeepsChanges(changed: changed, saving: saving))
  }

  fileprivate func discardQuestion(_ asking: Binding<Bool>) -> some View {
    modifier(DiscardQuestion(asking: asking))
  }
}

private struct DiscardQuestion: ViewModifier {
  @Environment(\.dismiss) private var dismiss
  @Binding var asking: Bool

  func body(content: Content) -> some View {
    content.confirmationDialog("Discard your changes?", isPresented: $asking, titleVisibility: .visible) {
      Button("Discard changes", role: .destructive) { dismiss() }
    }
  }
}

private struct KeepsChanges: ViewModifier {
  let changed: Bool
  let saving: Bool
  @State private var asking = false

  func body(content: Content) -> some View {
    content
      .interactiveDismissDisabled(saving || changed)
      #if canImport(UIKit)
        .background { RefusedSwipe { asking = !saving } }
      #endif
      .discardQuestion($asking)
  }
}
