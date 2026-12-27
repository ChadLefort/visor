import SwiftUI

#if os(iOS)
  extension View {
    // oxlint-disable-next-line visor/comments -- iOS lifts every page on screen for a keyboard, whichever pane it's for
    /// Leaves a page as it is under a keyboard that types in another pane, also when that pane covers it. Each pushed
    /// page needs it, since iOS lifts them one by one.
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
#else
  extension View {
    func ignoresOtherPanesKeyboard() -> some View { self }
  }
#endif
