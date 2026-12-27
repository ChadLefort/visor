import SwiftUI
import VisorKit

struct PaneWindowReader: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    GeometryReader { geometry in
      Color.clear.onChange(of: window(geometry), initial: true) { _, window in app.panes.window = window }
    }
    .ignoresSafeArea(.keyboard)
    .accessibilityHidden(true)
  }

  private func window(_ geometry: GeometryProxy) -> PhoneWindow {
    let insets = geometry.safeAreaInsets
    let size = CGSize(
      width: geometry.size.width + insets.leading + insets.trailing,
      height: geometry.size.height + insets.top + insets.bottom)

    return PhoneWindow(
      size: size, top: insets.top, leading: insets.leading, bottom: insets.bottom, trailing: insets.trailing,
      fold: geometry.phoneFold(in: size))
  }
}
