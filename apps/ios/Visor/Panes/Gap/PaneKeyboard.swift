import SwiftUI
import VisorKit

extension View {
  func followsPaneKeyboard() -> some View { modifier(PaneKeyboard()) }
}

private struct PaneKeyboard: ViewModifier {
  // oxlint-disable-next-line visor/comments -- a hardware keyboard leaves a bar of its own at the window's foot
  /// A hardware keyboard's bar is lower than this and moves nothing.
  private static let least = 120.0
  // oxlint-disable-next-line visor/comments -- the strip's page draws its own bar's fade, which is off the screen
  /// How far the fade behind the clock reaches, in safe areas.
  private static let fade = 1.35

  @Environment(AppModel.self) private var app

  func body(content: Content) -> some View {
    let panes = app.panes

    content
      .overlay(alignment: .topLeading) {
        ForEach(panes.strips, id: \.pane) { strip in
          Button {
            panes.focus(strip.pane)
          } label: {
            LinearGradient(colors: [Palette.bg, Palette.bg, .clear], startPoint: .top, endPoint: .bottom)
              .frame(height: panes.window.top * Self.fade)
              .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
              .contentShape(.rect)
          }
          .buttonStyle(.plain)
          .frame(width: strip.frame.width, height: strip.frame.maxY)
          .offset(x: strip.frame.minX)
          .transition(.opacity)
          .accessibilityLabel("Stop typing and go to \(panes.name(strip.pane))")
        }
      }
      .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillChangeFrameNotification)) { note in
        panes.keyboard = top(note)
      }
  }

  private func top(_ note: Notification) -> Double? {
    guard let field = FocusedField.current, let window = field.window, typesInPane(field),
      let end = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect
    else { return nil }

    let frame = window.convert(end, from: window.screen.coordinateSpace)

    return window.bounds.maxY - frame.minY < Self.least ? nil : frame.minY
  }

  private func typesInPane(_ field: UIView) -> Bool {
    if sequence(first: field, next: \.superview).contains(where: { $0.next is UITabBarController }) { return true }

    let covered = app.paletteOpen || app.compose != nil || app.addingTodo || app.pullComment != nil || app.mascot != nil

    return app.panes.focused.asking != nil && !covered
  }
}

extension PhonePaneStore {
  fileprivate var strips: [(pane: PaneID, frame: CGRect)] {
    frames.panes.compactMap { $1.visible && $1.frame.minY < 0 ? ($0, $1.frame) : nil }
  }
}

private final class FocusedField {
  weak var view: UIView?

  static var current: UIView? {
    let found = FocusedField()

    UIApplication.shared.sendAction(#selector(UIView.reportFocus), to: nil, from: found, for: nil)

    return found.view
  }
}

extension UIView {
  @objc fileprivate func reportFocus(to field: Any) { (field as? FocusedField)?.view = self }
}
