import SwiftUI
import VisorKit

extension View {
  func followsPaneKeyboard() -> some View { modifier(PaneKeyboard()) }

  // oxlint-disable-next-line visor/comments -- iOS lifts every page on screen for a keyboard, whichever pane it's for
  /// Leaves a page as it is under a keyboard that types in another pane, also when that pane covers it.
  func ignoresOtherPanesKeyboard() -> some View { modifier(OtherPanesKeyboard()) }
}

private struct OtherPanesKeyboard: ViewModifier {
  @Environment(\.paneCue) private var cue
  @Environment(\.paneShown) private var shown

  func body(content: Content) -> some View {
    let ignores = !shown || cue?.focused == false

    content
      .ignoresSafeArea(ignores ? .keyboard : [], edges: .bottom)
      .background { if ignores { PageBackdrop(color: UIColor(Palette.bg)) } }
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI paints no background where the bar and the keyboard leave a page no room
/// Gives UIKit's own view behind a page the page's color. Where a pane's bar and another pane's keyboard leave the page
/// no room, SwiftUI doesn't paint behind the bar and that view shows, in black or white.
private struct PageBackdrop: UIViewRepresentable {
  let color: UIColor

  func makeUIView(context: Context) -> Painter { Painter() }

  func updateUIView(_ view: Painter, context: Context) { view.color = color }

  final class Painter: UIView {
    var color: UIColor? { didSet { paint() } }

    override func didMoveToWindow() {
      super.didMoveToWindow()
      paint()
    }

    private func paint() {
      let page = sequence(first: self as UIResponder, next: \.next).lazy.compactMap { $0 as? UIViewController }.first

      page?.view.backgroundColor = color
    }
  }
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
