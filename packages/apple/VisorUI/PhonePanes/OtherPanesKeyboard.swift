import SwiftUI

#if os(iOS)
  extension View {
    // oxlint-disable-next-line visor/comments -- iOS lifts every page for any pane's keyboard, also one that covers the page, and one by one, so each pushed page needs this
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

  // oxlint-disable-next-line visor/comments -- where a bar and another pane's keyboard leave a page no room, SwiftUI paints nothing and UIKit's view shows black or white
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
