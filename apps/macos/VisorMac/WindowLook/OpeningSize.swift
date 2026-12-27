import AppKit
import SwiftUI

extension View {
  func opensAtItsLastSize() -> some View { background { OpeningSize() } }
}

private struct OpeningSize: NSViewRepresentable {
  func makeNSView(context: Context) -> OpeningSizeView { OpeningSizeView() }

  func updateNSView(_ view: OpeningSizeView, context: Context) {}
}

private final class OpeningSizeView: NSView {
  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    guard let window else { return }

    // oxlint-disable-next-line visor/comments -- SwiftUI saves a window's frame under its scene id but opens it at the default size, which it sets after this and caps at 90% of the screen
    DispatchQueue.main.async {
      if !window.setFrameUsingName(VisorWindow.main), !window.isZoomed { window.zoom(nil) }
    }
  }
}
