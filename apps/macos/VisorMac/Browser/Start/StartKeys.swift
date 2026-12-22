import SwiftUI
import VisorKit

struct StartKeys: NSViewRepresentable {
  let start: BrowserStart
  let stops: [StartStop]
  let open: (String) -> Void

  func makeNSView(context: Context) -> StartKeysView { StartKeysView(start: start) }

  func updateNSView(_ view: StartKeysView, context: Context) {
    view.stops = stops
    view.open = open
  }
}

extension View {
  func startStop(
    _ section: NewTab.SectionID, _ url: String, in shape: some InsettableShape, start: BrowserStart
  )
    -> some View
  {
    modifier(StartStopMark(id: StartStop.id(section, url), shape: shape, start: start))
  }
}

private struct StartStopMark<S: InsettableShape>: ViewModifier {
  let id: String
  let shape: S
  let start: BrowserStart

  func body(content: Content) -> some View {
    content
      .overlay {
        if start.holdsKeys, start.cursor == id {
          shape.strokeBorder(Palette.blue, lineWidth: VimFocusRing.shared.width).allowsHitTesting(false)
        }
      }
      .onGeometryChange(for: CGRect.self) { [space = BrowserStartPage.space] in
        $0.frame(in: .named(space))
      } action: {
        start.drew(id, at: $0)
      }
      .onDisappear { start.drew(id, at: nil) }
      .id(id)
  }
}
