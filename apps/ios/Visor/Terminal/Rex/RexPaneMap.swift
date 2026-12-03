import SwiftUI
import VisorKit

struct RexLayoutPreview: View {
  let tiles: [RexTile]
  let active: String?

  init(window: RexSessions.Window, current: String?) {
    tiles = window.tiles
    active = current.flatMap { block in window.panes.contains { $0.id == block } ? block : nil } ?? window.shown
  }

  init(tiles: [RexTile], active: String?) {
    self.tiles = tiles
    self.active = active
  }

  var body: some View {
    GeometryReader { geometry in
      ZStack(alignment: .topLeading) {
        ForEach(tiles) { tile in
          let frame = CGRect(
            x: tile.frame.minX * geometry.size.width, y: tile.frame.minY * geometry.size.height,
            width: tile.frame.width * geometry.size.width, height: tile.frame.height * geometry.size.height
          )
          .insetBy(dx: 1, dy: 1)
          let selected = tile.id == active
          let corner = min(4, frame.height / 4)

          RoundedRectangle(cornerRadius: corner)
            .fill(selected ? Palette.accent.opacity(0.45) : Palette.panelLight)
            .overlay {
              RoundedRectangle(cornerRadius: corner).stroke(selected ? Palette.accent : Palette.border, lineWidth: 1)
            }
            .shadow(color: .black.opacity(tile.floating ? 0.35 : 0), radius: 3)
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
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  let window: RexSessions.Window
  let current: String?
  let width: CGFloat
  let pick: (RexSessions.Pane) -> Void
  @State private var pressing = false

  var body: some View {
    RexLayoutPreview(window: window, current: current)
      .frame(width: width)
      .scaleEffect(pressing && !reduceMotion ? 0.88 : 1)
      .animation(pressing ? .easeIn(duration: 0.35) : .snappy(duration: 0.15), value: pressing)
      .padding(.vertical, 8)
      .padding(.horizontal, 4)
      .overlay { PaneMapHold(pressing: { pressing = $0 }, changed: held) }
      .accessibilityElement()
      .accessibilityLabel(label)
      .accessibilityAddTraits(.isButton)
      .accessibilityHint("Shows the panes large to switch to one")
      .accessibilityAction { open() }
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
      open()
      app.panePeek?.track(point, in: window)
    case .changed:
      app.panePeek?.track(point, in: window)
    case .ended:
      guard let peek = app.panePeek, let pane = peek.release(in: window) else { return }

      app.panePeek = nil
      peek.choose(pane)
    default:
      _ = app.panePeek?.release(in: nil)
    }
  }

  private func open() {
    app.panePeek = RexPanePeek(window: window.id, current: current ?? window.shown, pick: pick)
  }
}

// oxlint-disable-next-line visor/comments
// A UIKit recognizer rather than a SwiftUI gesture: inside a scroll view, SwiftUI holds a gesture
// back until the scroll view's pan fails, which for a finger held still is only when it lifts. Moving
// before the hold fires fails it, so the list under the map still scrolls.
private struct PaneMapHold: UIViewRepresentable {
  let pressing: (Bool) -> Void
  let changed: (UIGestureRecognizer.State, CGPoint) -> Void

  func makeCoordinator() -> Coordinator { Coordinator() }

  func makeUIView(context: Context) -> UIView {
    let view = UIView()
    let press = Press(target: context.coordinator, action: #selector(Coordinator.pressed(_:)))

    press.coordinator = context.coordinator
    view.addGestureRecognizer(press)

    return view
  }

  func updateUIView(_ view: UIView, context: Context) {
    context.coordinator.pressing = pressing
    context.coordinator.changed = changed
  }

  final class Coordinator: NSObject {
    var pressing: (Bool) -> Void = { _ in }
    var changed: (UIGestureRecognizer.State, CGPoint) -> Void = { _, _ in }
    private let impact = UIImpactFeedbackGenerator(style: .medium)

    func touched() {
      impact.prepare()
      pressing(true)
    }

    func letGo() { pressing(false) }

    @objc func pressed(_ press: UIGestureRecognizer) {
      if press.state == .began { impact.impactOccurred() }

      changed(press.state, press.location(in: nil))
    }
  }

  // oxlint-disable-next-line visor/comments
  // It times the hold itself because the context menu and drag interactions around the map make every
  // UILongPressGestureRecognizer under them wait until they give up, which for a finger held still is
  // only when it lifts.
  final class Press: UIGestureRecognizer {
    weak var coordinator: Coordinator?
    private var start: CGPoint?
    private var hold: Task<Void, Never>?

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
      super.touchesBegan(touches, with: event)

      guard start == nil, let touch = touches.first else {
        state = .failed
        return
      }

      start = touch.location(in: nil)
      hold = Task { [weak self] in
        try? await Task.sleep(for: .milliseconds(350))

        guard let self, !Task.isCancelled, state == .possible else { return }

        state = .began
      }
      coordinator?.touched()
    }

    override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
      super.touchesMoved(touches, with: event)

      guard let start, let point = touches.first?.location(in: nil) else { return }

      if state == .possible {
        if hypot(point.x - start.x, point.y - start.y) > 10 { state = .failed }
      } else {
        state = .changed
      }
    }

    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
      super.touchesEnded(touches, with: event)
      state = state == .possible ? .failed : .ended
    }

    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
      super.touchesCancelled(touches, with: event)
      state = state == .possible ? .failed : .cancelled
    }

    override func reset() {
      super.reset()
      hold?.cancel()
      hold = nil
      start = nil
      coordinator?.letGo()
    }

    // oxlint-disable-next-line visor/comments
    // The window menu around the map waits for the hold to fail, so holding the map opens the panes
    // rather than the menu. A scroll view's pan doesn't wait, or the list would stall under a finger.
    override func shouldBeRequiredToFail(by other: UIGestureRecognizer) -> Bool {
      !(other.view is UIScrollView)
    }
  }
}
