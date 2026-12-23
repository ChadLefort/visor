import AppKit
import Observation
import QuartzCore
import SwiftUI
import VisorKit

@Observable
final class PaneDividerOverlay {
  static let shared = PaneDividerOverlay()

  @ObservationIgnored private(set) var mark: PaneDividerMark?
  @ObservationIgnored var onMarkChange: ((PaneDividerMark?) -> Void)?
  private(set) var resizeRevision = 0
  private(set) var suppressesEdge = false
  @ObservationIgnored private var flashTask: Task<Void, Never>?

  func set(_ next: PaneDividerMark?) {
    guard mark != next else { return }

    mark = next
    onMarkChange?(next)
  }

  func setSuppressesEdge(_ next: Bool) {
    guard suppressesEdge != next else { return }

    suppressesEdge = next
  }

  func flash(_ next: PaneDividerMark, for duration: Duration) {
    set(next)
    flashTask?.cancel()
    flashTask = Task {
      try? await Task.sleep(for: duration)

      if !Task.isCancelled { set(nil) }
    }
  }

  func cancelFlash() {
    flashTask?.cancel()
    flashTask = nil
  }

  func didEndResize() { resizeRevision += 1 }
}

final class PaneDividerView: NSView {
  static let reach = 2.0
  private static let dwell = Duration.milliseconds(80)
  private static let step = 0.05

  var divider: PaneDivider {
    didSet { frame = Self.frame(of: divider) }
  }

  private let store: PaneStore
  private weak var canvas: PaneCanvasView?
  private var waiting: Task<Void, Never>?
  private var inside = false
  private var dragging = false
  private var grab = 0.0
  private var snappedAt: Double?

  init(divider: PaneDivider, store: PaneStore, canvas: PaneCanvasView) {
    self.divider = divider
    self.store = store
    self.canvas = canvas
    super.init(frame: Self.frame(of: divider))
    addTrackingArea(
      NSTrackingArea(rect: .zero, options: [.mouseEnteredAndExited, .activeInKeyWindow, .inVisibleRect], owner: self))
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  private static func frame(of divider: PaneDivider) -> CGRect {
    let row = divider.axis == .row

    return divider.frame.insetBy(dx: row ? -reach : 0, dy: row ? 0 : -reach)
  }

  override var isFlipped: Bool { true }

  override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

  override func resetCursorRects() {
    addCursorRect(bounds, cursor: divider.axis == .row ? .columnResize : .rowResize)
  }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    guard window == nil else { return }

    waiting?.cancel()
    inside = false

    if dragging {
      dragging = false
      canvas?.endDividerDrag()
      PaneDividerOverlay.shared.set(nil)
    }
  }

  override func mouseEntered(with event: NSEvent) {
    inside = true
    waiting = Task {
      try? await Task.sleep(for: Self.dwell)

      if !Task.isCancelled, PaneDividerOverlay.shared.mark == nil {
        PaneDividerOverlay.shared.set(mark(at: divider.middle, dragging: false))
      }
    }
  }

  override func mouseExited(with event: NSEvent) {
    inside = false
    waiting?.cancel()

    if PaneDividerOverlay.shared.mark?.dragging == false { PaneDividerOverlay.shared.set(nil) }
  }

  override func mouseDown(with event: NSEvent) {
    waiting?.cancel()
    PaneDividerOverlay.shared.cancelFlash()

    if event.clickCount == 2 {
      if event.modifierFlags.contains(.option) { store.evenAll() } else { store.resize(divider, to: 0.5) }

      Haptics.alignment()

      return
    }

    grab = position(event) - divider.middle
    snappedAt = nil
    dragging = true
    canvas?.beginDividerDrag(divider)
    PaneDividerOverlay.shared.set(mark(at: divider.middle, dragging: true))
  }

  override func mouseDragged(with event: NSEvent) {
    guard dragging else { return }

    let wanted = position(event) - grab
    let settled =
      event.modifierFlags.contains(.command)
      ? (position: wanted, snapped: false)
      : PaneSnap.settle(wanted, for: divider, among: canvas?.dividers ?? [], gap: PaneFrames.gap)

    if settled.snapped, snappedAt != settled.position { Haptics.alignment() }

    snappedAt = settled.snapped ? settled.position : nil

    let share = divider.share(at: settled.position, gap: PaneFrames.gap)
    let nextMark = mark(at: divider.position(of: share, gap: PaneFrames.gap), dragging: true)

    canvas?.updateDividerDrag(to: share, mark: nextMark)
  }

  override func mouseUp(with event: NSEvent) {
    guard dragging else { return }

    dragging = false
    canvas?.endDividerDrag()
    PaneDividerOverlay.shared.set(inside ? mark(at: divider.middle, dragging: false) : nil)
  }

  // MARK: Keys

  // oxlint-disable-next-line visor/comments -- macOS Full Keyboard Access tabs to views that can become key views
  /// With Full Keyboard Access on, Tab reaches the divider, and the arrows, Home, End and Return then move it.
  override var acceptsFirstResponder: Bool { NSApp.isFullKeyboardAccessEnabled }

  override var canBecomeKeyView: Bool { NSApp.isFullKeyboardAccessEnabled }

  override func becomeFirstResponder() -> Bool {
    PaneDividerOverlay.shared.set(mark(at: divider.middle, dragging: false))

    return true
  }

  override func resignFirstResponder() -> Bool {
    if PaneDividerOverlay.shared.mark?.dragging == false { PaneDividerOverlay.shared.set(nil) }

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

    if abs(share - 0.5) < 0.005 { Haptics.alignment() }

    DispatchQueue.main.async { [weak self] in
      guard let self, self.window?.firstResponder === self else { return }

      PaneDividerOverlay.shared.set(self.mark(at: self.divider.middle, dragging: false))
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

final class PaneDividerOverlayView: NSView {
  private static let gripSize = CGSize(width: 24, height: 28)
  private static let past = 15.0
  private static let margin = 8.0
  private static let chipRadius = 8.0

  private let barLayer = CALayer()
  private let gripView = NSView()
  private let gripIcon = NSImageView()
  private let chipView = NSView()
  private let chipLabel = NSTextField(labelWithString: "")
  private var lastMark: PaneDividerMark?
  private var lastAxis: PaneAxis?
  private var lastLeading: Int?
  private var chipSize = CGSize.zero
  private var gripBox = CGSize.zero

  override init(frame frameRect: NSRect) {
    super.init(frame: frameRect)
    wantsLayer = true
    layer?.masksToBounds = false

    barLayer.cornerRadius = 2
    barLayer.cornerCurve = .continuous
    barLayer.opacity = 0
    layer?.addSublayer(barLayer)

    gripView.wantsLayer = true
    gripView.layer?.cornerRadius = Self.chipRadius
    gripView.layer?.cornerCurve = .continuous
    gripView.layer?.borderWidth = 1
    gripView.isHidden = true
    gripIcon.imageScaling = .scaleNone
    gripView.addSubview(gripIcon)
    addSubview(gripView)

    chipView.wantsLayer = true
    chipView.layer?.cornerRadius = Self.chipRadius
    chipView.layer?.cornerCurve = .continuous
    chipView.layer?.borderWidth = 1
    chipView.isHidden = true
    chipLabel.font = NSFont.monospacedSystemFont(ofSize: 11.5, weight: .medium)
    chipLabel.alignment = .center
    chipLabel.lineBreakMode = .byClipping
    chipView.addSubview(chipLabel)
    addSubview(chipView)

    applyPalette()
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  override var isFlipped: Bool { true }

  override func hitTest(_ point: NSPoint) -> NSView? { nil }

  override func viewDidChangeEffectiveAppearance() {
    super.viewDidChangeEffectiveAppearance()
    applyPalette()
  }

  override func layout() {
    super.layout()

    if let lastMark { apply(lastMark, animated: false) }
  }

  func update(_ mark: PaneDividerMark?) {
    let visibilityChanged = (lastMark == nil) != (mark == nil)

    if visibilityChanged, mark != nil { applyPalette() }

    lastMark = mark
    apply(mark, animated: visibilityChanged && !DeskMotion.still)
  }

  private func applyPalette() {
    let accent = NSColor(Palette.accent)

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    barLayer.backgroundColor = accent.cgColor
    gripIcon.contentTintColor = accent
    gripView.layer?.backgroundColor = NSColor(Palette.panel.opacity(0.95)).cgColor
    gripView.layer?.borderColor = accent.cgColor
    chipLabel.textColor = NSColor(Palette.muted)
    chipView.layer?.backgroundColor = NSColor(Palette.bg.mix(with: .black, by: 0.25)).cgColor
    chipView.layer?.borderColor = NSColor(Palette.text.opacity(0.12)).cgColor
    CATransaction.commit()
  }

  private func apply(_ mark: PaneDividerMark?, animated: Bool) {
    guard let mark else {
      CATransaction.begin()
      CATransaction.setDisableActions(!animated)
      CATransaction.setAnimationDuration(DeskMotion.fast)
      barLayer.opacity = 0
      CATransaction.commit()
      gripView.isHidden = true
      chipView.isHidden = true

      return
    }

    let row = mark.axis == .row
    let middle = CGPoint(x: mark.frame.midX, y: mark.frame.midY)
    let barRect =
      row
      ? CGRect(x: middle.x - 2, y: mark.frame.minY, width: 4, height: mark.frame.height)
      : CGRect(x: mark.frame.minX, y: middle.y - 2, width: mark.frame.width, height: 4)

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    barLayer.frame = barRect

    if mark.dragging {
      let box = row ? Self.gripSize : CGSize(width: Self.gripSize.height, height: Self.gripSize.width)

      if lastAxis != mark.axis || gripBox != box {
        lastAxis = mark.axis
        gripBox = box

        let config = NSImage.SymbolConfiguration(pointSize: 12, weight: .semibold)
        let name = row ? "arrow.left.and.right" : "arrow.up.and.down"

        gripIcon.image = NSImage(systemSymbolName: name, accessibilityDescription: nil)?
          .withSymbolConfiguration(config)
        gripView.layer?.transform = CATransform3DIdentity
        gripView.frame = CGRect(origin: .zero, size: box)
        gripIcon.frame = CGRect(origin: .zero, size: box)
      }

      gripView.layer?.transform = CATransform3DMakeTranslation(
        (middle.x - gripBox.width / 2).rounded(), (middle.y - gripBox.height / 2).rounded(), 0)
      gripView.isHidden = false

      if lastLeading != mark.leading {
        lastLeading = mark.leading
        chipLabel.stringValue = "\(mark.leading)% · \(100 - mark.leading)%"
        chipLabel.sizeToFit()

        let labelSize = chipLabel.frame.size
        let nextChipSize = CGSize(width: ceil(labelSize.width) + 16, height: ceil(labelSize.height) + 10)

        if chipSize != nextChipSize {
          chipSize = nextChipSize
          chipView.layer?.transform = CATransform3DIdentity
          chipView.frame = CGRect(origin: .zero, size: nextChipSize)
        }

        chipLabel.frame = CGRect(
          x: ((nextChipSize.width - labelSize.width) / 2).rounded(),
          y: ((nextChipSize.height - labelSize.height) / 2).rounded(),
          width: labelSize.width, height: labelSize.height)
      }

      let reach = Self.gripSize.height / 2 + Self.past
      let after =
        row
        ? middle.y + reach + chipSize.height + Self.margin <= bounds.height
        : middle.x + reach + chipSize.width + Self.margin <= bounds.width
      let chipOrigin: CGPoint =
        if row {
          CGPoint(
            x: Self.clamp(middle.x, half: chipSize.width / 2, in: bounds.width) - chipSize.width / 2,
            y: after ? middle.y + reach : middle.y - reach - chipSize.height)
        } else {
          CGPoint(
            x: after ? middle.x + reach : middle.x - reach - chipSize.width,
            y: Self.clamp(middle.y, half: chipSize.height / 2, in: bounds.height) - chipSize.height / 2)
        }

      chipView.layer?.transform = CATransform3DMakeTranslation(chipOrigin.x.rounded(), chipOrigin.y.rounded(), 0)
      chipView.isHidden = false
    } else {
      gripView.isHidden = true
      chipView.isHidden = true
    }

    CATransaction.commit()

    CATransaction.begin()
    CATransaction.setDisableActions(!animated)
    CATransaction.setAnimationDuration(DeskMotion.fast)
    barLayer.opacity = 1
    CATransaction.commit()
  }

  private static func clamp(_ value: Double, half: Double, in limit: Double) -> Double {
    let low = half + margin
    let high = max(low, limit - half - margin)

    return min(max(value, low), high)
  }
}
