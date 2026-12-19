#if DEBUG
  import SwiftUI

  extension View {
    // oxlint-disable-next-line visor/comments -- -VisorShow is passed by the screenshot scripts; moving an NSPopover anchor closes it
    /// For screenshots: `-VisorShow <name>` runs `show` once `ready` and the view has held still a moment, since a
    /// capture resizes the window and moving a popover's anchor closes the popover.
    func showsForCapture(_ name: String, ready: Bool = true, show: @escaping () -> Void) -> some View {
      modifier(ShowForCapture(name: name, ready: ready, show: show))
    }
  }

  private struct ShowForCapture: ViewModifier {
    let name: String
    let ready: Bool
    let show: () -> Void
    @State private var place = CGRect.zero

    func body(content: Content) -> some View {
      content
        .onGeometryChange(for: CGRect.self) {
          $0.frame(in: .global)
        } action: {
          place = $0
        }
        .task(id: Showing(ready: ready, place: place)) {
          guard ready, DemoMode.panel == name else { return }

          try? await Task.sleep(for: .seconds(1))

          if !Task.isCancelled { show() }
        }
    }
  }

  private struct Showing: Equatable {
    let ready: Bool
    let place: CGRect
  }
#endif
