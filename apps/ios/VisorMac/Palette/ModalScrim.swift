import SwiftUI

struct ModalScrim: View {
  let label: String
  let close: () -> Void

  var body: some View {
    Palette.bg.opacity(0.12)
      .ignoresSafeArea()
      .contentShape(.rect)
      .onTapGesture(perform: close)
      .accessibilityLabel(label)
      .accessibilityAddTraits(.isButton)
  }
}

extension View {
  func blursUnderModal() -> some View { modifier(UnderModal()) }
}

private struct UnderModal: ViewModifier {
  @Environment(AppModel.self) private var app

  func body(content: Content) -> some View {
    let covered = app.paletteOpen || Keyboard.shared.guideOpen

    content
      .blur(radius: PaneMap.shared.open ? 14 : covered ? 6 : 0)
      .animation(DeskMotion.fade, value: covered)
      .animation(DeskMotion.fade, value: PaneMap.shared.open)
  }
}
