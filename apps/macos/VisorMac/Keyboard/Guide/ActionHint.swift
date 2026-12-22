import SwiftUI
import VisorKit

extension View {
  func hint(_ label: String, action: String, placement: HintPlacement = .below) -> some View {
    modifier(ActionHint(label: label, action: action, placement: placement))
  }
}

private struct ActionHint: ViewModifier {
  let label: String
  let action: String
  let placement: HintPlacement
  @Environment(Keyboard.self) private var keyboard

  func body(content: Content) -> some View {
    content.hint(label, keys: keyboard.preferences.keys.labels(action).first, placement: placement)
  }
}
