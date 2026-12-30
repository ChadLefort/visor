#if os(macOS)
  import SwiftUI

  // oxlint-disable-next-line visor/comments -- SwiftUI's animations stop while the main thread builds the next page, so Core Animation fades a picture of the old one
  final class PageFade: ClickThroughView {
    var armed = false

    override func viewWillMove(toWindow next: NSWindow?) {
      super.viewWillMove(toWindow: next)

      if next == nil { start() }
    }

    override func viewDidHide() {
      super.viewDidHide()
      start()
    }

    private func start() {
      guard armed, !DeskMotion.still else { return }

      armed = false

      let pane = sequence(first: self as NSView, next: \.superview).first { $0 is PaneContainerView }

      (pane ?? window?.contentView)?.layer?.crossfade(for: Motion.handoverDuration)
    }
  }

  struct PageFadeAnchor: NSViewRepresentable {
    let fade: PageFade

    func makeNSView(context: Context) -> PageFade { fade }
    func updateNSView(_ fade: PageFade, context: Context) {}
  }
#endif
