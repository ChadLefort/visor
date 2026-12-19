import SwiftUI

struct ModalScrim: View {
  let label: String
  let close: () -> Void

  var body: some View {
    Color.black.opacity(0.5)
      .ignoresSafeArea()
      .onTapGesture(perform: close)
      .accessibilityLabel(label)
      .accessibilityAddTraits(.isButton)
  }
}
