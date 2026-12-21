import AppKit
import SwiftUI
import VisorKit

final class PaneDividerView: NSView {
  static let reach = 2.0
  private static let dwell = Duration.milliseconds(80)
  private static let step = 0.05

  var divider: PaneDivider {
    didSet {
      let row = divider.axis == .row

      frame = divider.frame.insetBy(dx: row ? -Self.reach : 0, dy: row ? 0 : -Self.reach)
    }
  }

  private let store: PaneStore
  private weak var canvas: PaneCanvasView?
  private var waiting: Task<Void, Never>?
  private var inside = false
  private var grab = 0.0
  private var snappedAt: Double?

  init(divider: PaneDivider, store: PaneStore, canvas: PaneCanvasView) {
    self.divider = divider
    self.store = store
    self.canvas = canvas
    super.init(frame: .zero)
    addTrackingArea(
      NSTrackingArea(rect: .zero, options: [.mouseEnteredAndExited, .activeInKeyWindow, .inVisibleRect], owner: self))
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  override var isFlipped: Bool { true }

  override func resetCursorRects() {
    addCursorRect(bounds, cursor: divider.axis == .row ? .columnResize : .rowResize)
  }

  override func mouseEntered(with event: NSEvent) {
    inside = true
    waiting = Task {
      try? await Task.sleep(for: Self.dwell)

      if !Task.isCancelled, store.divider == nil { store.divider = mark(at: divider.middle, dragging: false) }
    }
  }

  override func mouseExited(with event: NSEvent) {
    inside = false
    waiting?.cancel()

    if store.divider?.dragging == false { store.divider = nil }
  }

  override func mouseDown(with event: NSEvent) {
    waiting?.cancel()

    if event.clickCount == 2 {
      if event.modifierFlags.contains(.option) { store.evenAll() } else { store.resize(divider, to: 0.5) }

      return
    }

    grab = position(event) - divider.middle
    snappedAt = nil
    store.animates = false
    store.divider = mark(at: divider.middle, dragging: true)
  }

  override func mouseDragged(with event: NSEvent) {
    guard store.divider?.dragging == true else { return }

    let wanted = position(event) - grab
    let settled =
      event.modifierFlags.contains(.command)
      ? (position: wanted, snapped: false)
      : PaneSnap.settle(wanted, for: divider, among: canvas?.dividers ?? [], gap: PaneFrames.gap)

    if settled.snapped, snappedAt != settled.position { Haptics.alignment() }

    snappedAt = settled.snapped ? settled.position : nil
    move(to: divider.share(at: settled.position, gap: PaneFrames.gap))
  }

  override func mouseUp(with event: NSEvent) {
    guard store.divider?.dragging == true else { return }

    store.animates = true
    store.divider = inside ? mark(at: divider.middle, dragging: false) : nil
  }

  // MARK: Keys

  // oxlint-disable-next-line visor/comments -- macOS Full Keyboard Access tabs to views that can become key views
  /// With Full Keyboard Access on, Tab reaches the divider, and the arrows, Home, End and Return then move it.
  override var acceptsFirstResponder: Bool { NSApp.isFullKeyboardAccessEnabled }

  override var canBecomeKeyView: Bool { NSApp.isFullKeyboardAccessEnabled }

  override func becomeFirstResponder() -> Bool {
    store.divider = mark(at: divider.middle, dragging: false)

    return true
  }

  override func resignFirstResponder() -> Bool {
    if store.divider?.dragging == false { store.divider = nil }

    return true
  }

  override func keyDown(with event: NSEvent) {
    let row = divider.axis == .row

    switch KeyChord(event)?.key {
    case "ArrowLeft" where row, "ArrowUp" where !row: step(-Self.step)
    case "ArrowRight" where row, "ArrowDown" where !row: step(Self.step)
    case "Home": step(-1)
    case "End": step(1)
    case "Enter": settle(at: 0.5)
    default: super.keyDown(with: event)
    }
  }

  private func step(_ by: Double) {
    let gap = PaneFrames.gap

    settle(at: divider.share(at: divider.position(of: share + by, gap: gap), gap: gap))
  }

  private func settle(at share: Double) {
    store.resize(divider, to: share)

    DispatchQueue.main.async { [weak self] in
      guard let self, self.window?.firstResponder === self else { return }

      self.store.divider = self.mark(at: self.divider.middle, dragging: false)
    }
  }

  // MARK: Accessibility

  override func isAccessibilityElement() -> Bool { true }

  override func accessibilityCustomActions() -> [NSAccessibilityCustomAction]? {
    [
      NSAccessibilityCustomAction(name: "Even the two sides") { [weak self] in
        self?.settle(at: 0.5)

        return true
      }
    ]
  }

  override func accessibilityRole() -> NSAccessibility.Role? { .splitter }

  override func accessibilityLabel() -> String? { "Pane divider" }

  override func accessibilityValue() -> Any? { "\(percent(share)) percent" }

  override func accessibilityPerformIncrement() -> Bool {
    step(Self.step)

    return true
  }

  override func accessibilityPerformDecrement() -> Bool {
    step(-Self.step)

    return true
  }

  private var share: Double { divider.share(at: divider.middle, gap: PaneFrames.gap) }

  private func move(to share: Double) {
    store.resize(divider, to: share)
    store.divider = mark(at: divider.position(of: share, gap: PaneFrames.gap), dragging: true)
  }

  private func position(_ event: NSEvent) -> Double {
    guard let canvas else { return divider.middle }

    let point = canvas.convert(event.locationInWindow, from: nil)

    return divider.axis == .row ? point.x : point.y
  }

  private func percent(_ share: Double) -> Int { Int((share * 100).rounded()) }

  private func mark(at middle: Double, dragging: Bool) -> PaneDividerMark {
    let gap = PaneFrames.gap
    let frame =
      divider.axis == .row
      ? CGRect(x: middle - gap / 2, y: divider.frame.minY, width: gap, height: divider.frame.height)
      : CGRect(x: divider.frame.minX, y: middle - gap / 2, width: divider.frame.width, height: gap)

    return PaneDividerMark(
      frame: frame, axis: divider.axis, dragging: dragging, leading: percent(divider.share(at: middle, gap: gap)))
  }
}

struct PaneDividerLook: View {
  private static let grip = CGSize(width: 24, height: 28)
  private static let past = 15.0
  private static let chipRoom = CGSize(width: 96, height: 28)

  let mark: PaneDividerMark?

  var body: some View {
    GeometryReader { proxy in
      if let mark {
        let row = mark.axis == .row
        let middle = CGPoint(x: mark.frame.midX, y: mark.frame.midY)

        Capsule()
          .fill(Palette.accent)
          .frame(width: row ? 4 : mark.frame.width, height: row ? mark.frame.height : 4)
          .position(middle)
          .transition(.opacity)

        if mark.dragging {
          let reach = Self.grip.height / 2 + Self.past
          let after =
            row
            ? middle.y + reach + Self.chipRoom.height <= proxy.size.height
            : middle.x + reach + Self.chipRoom.width <= proxy.size.width
          let by = after ? reach : -reach

          grip(row: row).position(middle)

          shares(mark)
            .frame(width: 0, height: 0, alignment: row ? (after ? .top : .bottom) : (after ? .leading : .trailing))
            .position(x: middle.x + (row ? 0 : by), y: middle.y + (row ? by : 0))
        }
      }
    }
    .animation(DeskMotion.hover, value: mark == nil)
    .accessibilityHidden(true)
  }

  private static let chip = RoundedRectangle(cornerRadius: 8, style: .continuous)

  private func shares(_ mark: PaneDividerMark) -> some View {
    Text("\(mark.leading)% · \(100 - mark.leading)%")
      .font(.mono(11.5, weight: .medium))
      .foregroundStyle(Palette.muted)
      .padding(.vertical, 5)
      .padding(.horizontal, 8)
      .background(PaneLook.shade, in: Self.chip)
      .overlay { Self.chip.strokeBorder(Palette.text.opacity(0.12)) }
      .fixedSize()
  }

  private func grip(row: Bool) -> some View {
    Image(systemName: row ? "arrow.left.and.right" : "arrow.up.and.down")
      .font(.system(size: 12, weight: .semibold))
      .foregroundStyle(Palette.accent)
      .frame(width: row ? Self.grip.width : Self.grip.height, height: row ? Self.grip.height : Self.grip.width)
      .background(Palette.panel, in: Self.chip)
      .overlay { Self.chip.strokeBorder(Palette.accent) }
  }
}
