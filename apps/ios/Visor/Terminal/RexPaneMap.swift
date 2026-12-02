import SwiftUI
import VisorKit

struct RexLayoutPreview: View {
  let window: RexSessions.Window
  var current: String?

  var body: some View {
    let active = current.flatMap { block in window.panes.contains { $0.id == block } ? block : nil } ?? window.shown

    GeometryReader { geometry in
      ZStack(alignment: .topLeading) {
        ForEach(window.stacked) { pane in
          let frame = pane.frame(in: geometry.size).insetBy(dx: 1, dy: 1)
          let selected = pane.id == active
          let corner = min(4, frame.height / 4)

          RoundedRectangle(cornerRadius: corner)
            .fill(selected ? Palette.accent.opacity(0.45) : Palette.panelLight)
            .overlay {
              RoundedRectangle(cornerRadius: corner).stroke(selected ? Palette.accent : Palette.border, lineWidth: 1)
            }
            .shadow(color: .black.opacity(pane.floating ? 0.35 : 0), radius: 3)
            .frame(width: frame.width, height: frame.height)
            .offset(x: frame.minX, y: frame.minY)
        }
      }
    }
    .aspectRatio(1.6, contentMode: .fit)
    .accessibilityHidden(true)
  }
}

struct RexPaneMap: View {
  @Environment(AppModel.self) private var app
  let window: RexSessions.Window
  let current: String?
  let width: CGFloat
  let pick: (RexSessions.Pane) -> Void
  @State private var holds = 0

  var body: some View {
    RexLayoutPreview(window: window, current: current)
      .frame(width: width)
      .padding(.vertical, 8)
      .padding(.horizontal, 4)
      .contentShape(.rect)
      .gesture(PaneMapHold(changed: held))
      .sensoryFeedback(.selection, trigger: holds)
      .accessibilityElement()
      .accessibilityLabel(label)
      .accessibilityAddTraits(.isButton)
      .accessibilityHint("Shows the panes large to switch to one")
      .accessibilityAction { open(holding: false) }
  }

  private var label: String {
    let shown = current ?? window.shown
    let index = window.panes.firstIndex { $0.id == shown } ?? 0
    let name = window.panes.indices.contains(index) ? window.panes[index].name(index + 1) : "Pane"

    return "Panes: \(name), pane \(index + 1) of \(window.panes.count)"
  }

  private func held(_ state: UIGestureRecognizer.State, at point: CGPoint) {
    switch state {
    case .began:
      open(holding: true)
      app.panePeek?.track(point, in: window)
    case .changed:
      app.panePeek?.track(point, in: window)
    case .ended:
      guard let peek = app.panePeek, let pane = peek.release(in: window) else { return }

      app.panePeek = nil
      peek.pick(pane)
    default:
      _ = app.panePeek?.release(in: nil)
    }
  }

  private func open(holding: Bool) {
    holds += 1
    app.panePeek = RexPanePeek(window: window.id, current: current ?? window.shown, holding: holding, pick: pick)
  }
}

// oxlint-disable-next-line visor/comments
// UIKit's long press rather than SwiftUI's, which can't go on to track the finger once it fires. Moving
// before it fires fails it, so the list under the map still scrolls.
private struct PaneMapHold: UIGestureRecognizerRepresentable {
  let changed: (UIGestureRecognizer.State, CGPoint) -> Void

  func makeUIGestureRecognizer(context: Context) -> Press {
    let press = Press()

    press.minimumPressDuration = 0.35

    return press
  }

  func handleUIGestureRecognizerAction(_ recognizer: Press, context: Context) {
    changed(recognizer.state, context.converter.location(in: .global))
  }

  final class Press: UILongPressGestureRecognizer {
    // oxlint-disable-next-line visor/comments
    // The window menu around the map waits for the hold to fail, so holding the map opens the panes
    // rather than the menu. A scroll view's pan doesn't wait, or the list would stall under a finger.
    override func shouldBeRequiredToFail(by other: UIGestureRecognizer) -> Bool {
      !(other.view is UIScrollView)
    }
  }
}
