import AppKit
import QuartzCore
import SwiftUI
import VisorKit

protocol TranscriptShowing: TranscriptScrolling {
  func show(_ id: String)
  func scroll(by motion: VimMotion)
  func focusTranscript()
}

struct ConversationOutlineRail: View {
  let model: ConversationModel
  let scroll: TranscriptScroll
  @Environment(Keyboard.self) private var keyboard
  @Environment(\.desktopLayout) private var desktopLayout

  var body: some View {
    let marks = model.outlineMarks

    if marks.count > 1 {
      OutlineRailLayout(
        side: ReadingColumn.side, widening: ReadingColumn.widening(focusing: keyboard.focusing),
        pageWidth: desktopLayout.pageWidth, minInset: Space.xxs, maxInset: Space.md
      ) {
        OutlineTicksHost(marks: marks, scroll: scroll, theme: ThemeStore.shared.theme)
          .frame(
            width: CGFloat(OutlineRailLayoutMath.tickSide),
            height: CGFloat(OutlineRailLayoutMath.railHeight(count: marks.count))
          )
          .padding(.vertical, Space.xxs)
          .controlGlass(in: .capsule)
          .accessibilityElement(children: .contain)
          .accessibilityLabel("Conversation outline")
      }
    }
  }
}

private struct OutlineRailLayout: PlainLayout {
  let side: CGFloat
  let widening: Double
  let pageWidth: CGFloat
  let minInset: CGFloat
  let maxInset: CGFloat

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    proposal.replacingUnspecifiedDimensions(by: .zero)
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    guard let rail = subviews.first else { return }

    let column = ReadingColumn.width(in: max(bounds.width - side * 2, 0), widening: widening, pageWidth: pageWidth)
    let inset = CGFloat(
      OutlineRailLayoutMath.trailingInset(
        pane: Double(bounds.width), column: Double(column), minInset: Double(minInset), maxInset: Double(maxInset)))

    rail.place(at: CGPoint(x: bounds.maxX - inset, y: bounds.midY), anchor: .trailing, proposal: .unspecified)
  }
}

private struct OutlineTicksHost: NSViewRepresentable {
  let marks: [OutlineMark]
  let scroll: TranscriptScroll
  // swiftlint:disable:next unused_declaration - SwiftUI redraws the ticks for a new theme because this value changes
  let theme: VisorTheme

  func makeNSView(context: Context) -> OutlineTicksView {
    let view = OutlineTicksView()

    view.update(marks: marks, scroll: scroll)

    return view
  }

  func updateNSView(_ view: OutlineTicksView, context: Context) {
    view.update(marks: marks, scroll: scroll)
  }

  static func dismantleNSView(_ view: OutlineTicksView, coordinator: ()) {
    view.detach()
  }
}

private final class OutlineTicksView: NSView {
  private static let side = CGFloat(OutlineRailLayoutMath.tickSide)

  private var marks: [OutlineMark] = []
  private var indexByID: [String: Int] = [:]
  // oxlint-disable-next-line visor/comments -- VoiceOver loses its place when an element it is on is replaced
  /// The ticks as VoiceOver reads them, kept while the marks stay the same so it keeps its place.
  private var spoken: [OutlineTickAccessibilityElement] = []
  private weak var scroll: TranscriptScroll?
  private var currentID: String?
  private var scrollY: CGFloat = 0
  private var centeredHeight: CGFloat = 0
  private var hoveredIndex: Int?
  private var pressedIndex: Int?
  private var pressedHintIndex: Int?
  private var trackingArea: NSTrackingArea?
  private var lastFade: [CGFloat]?
  private let fadeLayer = CAGradientLayer()
  private let hintAnchor = HintAnchorView()

  override init(frame: NSRect) {
    super.init(frame: frame)
    wantsLayer = true
    layer?.mask = fadeLayer
    addSubview(hintAnchor)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError() }

  override var isFlipped: Bool { true }

  // oxlint-disable-next-line visor/comments -- AppKit walks every subview of a view that answers mouseDownCanMoveWindow during _resetDragMargins
  override var mouseDownCanMoveWindow: Bool { false }

  func update(marks nextMarks: [OutlineMark], scroll nextScroll: TranscriptScroll) {
    let marksChanged = nextMarks != marks

    if marksChanged {
      marks = nextMarks
      indexByID = Dictionary(uniqueKeysWithValues: nextMarks.enumerated().map { ($1.id, $0) })
      spoken = nextMarks.enumerated().map { index, mark in
        OutlineTickAccessibilityElement(
          parent: self, label: mark.label, frame: { [weak self] in self?.onScreen(index) ?? .zero },
          onPress: { [weak self] in self?.select(mark.id) })
      }

      if let hovered = hoveredIndex, !marks.indices.contains(hovered) { clearHover() }
    }

    if scroll !== nextScroll {
      detachObserver()
      scroll = nextScroll
      nextScroll.readingObserver = self
      nextScroll.onReadingChange = { [weak self] in self?.syncReading() }
    }

    syncReading(forceDisplay: true)
  }

  func detach() {
    clearHover()
    detachObserver()
  }

  private func detachObserver() {
    if scroll?.readingObserver === self {
      scroll?.onReadingChange = nil
      scroll?.readingObserver = nil
    }

    scroll = nil
  }

  private func syncReading(forceDisplay: Bool = false) {
    guard let scroll else { return }

    let nextID = OutlineRailLayoutMath.activeMarkID(
      in: marks, atLatest: scroll.untrackedAtLatest, readingMark: scroll.readingMark)
    let viewport = Double(bounds.height)
    let recenter = nextID != currentID || bounds.height != centeredHeight
    let nextScrollY: CGFloat =
      if recenter, let nextID, let index = indexByID[nextID] {
        CGFloat(OutlineRailLayoutMath.scrollCentering(index: index, count: marks.count, viewport: viewport))
      } else {
        CGFloat(OutlineRailLayoutMath.clampedScroll(Double(scrollY), count: marks.count, viewport: viewport))
      }

    let changed = nextID != currentID || abs(nextScrollY - scrollY) > 0.5

    currentID = nextID
    scrollY = nextScrollY
    centeredHeight = bounds.height

    if changed || forceDisplay {
      updateFadeMask()
      needsDisplay = true
      followPointer()
    }
  }

  override func layout() {
    super.layout()
    syncReading(forceDisplay: true)
  }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    if window == nil { clearHover() }
  }

  override func viewDidChangeEffectiveAppearance() {
    super.viewDidChangeEffectiveAppearance()
    needsDisplay = true
  }

  override func updateTrackingAreas() {
    super.updateTrackingAreas()

    if let trackingArea { removeTrackingArea(trackingArea) }

    let area = NSTrackingArea(
      rect: .zero, options: [.mouseEnteredAndExited, .mouseMoved, .activeInKeyWindow, .inVisibleRect],
      owner: self, userInfo: nil)

    addTrackingArea(area)
    trackingArea = area
    followPointer()
  }

  override func draw(_ dirtyRect: NSRect) {
    let range = OutlineRailLayoutMath.visibleRange(
      scrollY: Double(scrollY), viewport: Double(bounds.height), count: marks.count)

    guard !range.isEmpty else { return }

    let textColor = NSColor(Palette.text)
    let mutedColor = NSColor(Palette.muted)
    let dimColor = NSColor(Palette.dim)

    for index in range {
      let mark = marks[index]
      let current = mark.id == currentID
      let hovering = hoveredIndex == index
      let color = current || hovering ? textColor : mark.kind == .stage ? mutedColor : dimColor
      let pillWidth: CGFloat = current ? 12 : mark.kind == .stage ? 10 : 8
      let pillHeight: CGFloat = 2
      let x = (bounds.width - pillWidth) / 2
      let y = CGFloat(index) * Self.side - scrollY + (Self.side - pillHeight) / 2
      let rect = CGRect(x: x, y: y, width: pillWidth, height: pillHeight)

      color.setFill()
      NSBezierPath(roundedRect: rect, xRadius: 1, yRadius: 1).fill()
    }
  }

  override func mouseEntered(with event: NSEvent) {
    updateHover(at: event.locationInWindow)
  }

  override func mouseMoved(with event: NSEvent) {
    updateHover(at: event.locationInWindow)
  }

  override func mouseExited(with event: NSEvent) {
    clearHover()
  }

  override func mouseDown(with event: NSEvent) {
    let local = convert(event.locationInWindow, from: nil)
    let index = OutlineRailLayoutMath.tickIndex(
      atY: Double(local.y), scrollY: Double(scrollY), count: marks.count)

    pressedIndex = index
    pressedHintIndex = index
  }

  override func mouseUp(with event: NSEvent) {
    defer { pressedIndex = nil }

    let local = convert(event.locationInWindow, from: nil)

    guard bounds.contains(local),
      let index = OutlineRailLayoutMath.tickIndex(atY: Double(local.y), scrollY: Double(scrollY), count: marks.count),
      index == pressedIndex, marks.indices.contains(index)
    else { return }

    select(marks[index].id)
  }

  override func scrollWheel(with event: NSEvent) {
    let delta = event.hasPreciseScrollingDeltas ? event.scrollingDeltaY : event.scrollingDeltaY * Self.side
    let next = CGFloat(
      OutlineRailLayoutMath.clampedScroll(
        Double(scrollY - delta), count: marks.count, viewport: Double(bounds.height)))

    guard abs(next - scrollY) > 0.25 else { return }

    scrollY = next
    updateFadeMask()
    needsDisplay = true
    updateHover(at: event.locationInWindow)
  }

  override func isAccessibilityElement() -> Bool { false }

  override func accessibilityChildren() -> [Any]? {
    for (mark, tick) in zip(marks, spoken) { tick.setAccessibilitySelected(mark.id == currentID) }

    return spoken
  }

  private func onScreen(_ index: Int) -> NSRect {
    NSAccessibility.screenRect(fromView: self, rect: tickRect(index))
  }

  private func tickRect(_ index: Int) -> CGRect {
    CGRect(x: 0, y: CGFloat(index) * Self.side - scrollY, width: bounds.width, height: Self.side)
  }

  // oxlint-disable-next-line visor/comments -- AppKit sends no mouse event when a view moves under a still pointer
  /// Ticks that moved under a pointer at rest leave it over another tick, or over none.
  private func followPointer() {
    guard hoveredIndex != nil, let window else { return }

    updateHover(at: window.mouseLocationOutsideOfEventStream)
  }

  private func select(_ id: String) {
    (scroll?.owner as? any TranscriptShowing)?.show(id)
  }

  private func updateHover(at windowPoint: NSPoint) {
    let local = convert(windowPoint, from: nil)
    let next =
      bounds.contains(local)
      ? OutlineRailLayoutMath.tickIndex(atY: Double(local.y), scrollY: Double(scrollY), count: marks.count)
      : nil

    guard let index = next, marks.indices.contains(index) else {
      clearHover()

      return
    }

    let anchorRect = tickRect(index)

    if hoveredIndex != index {
      if let pressedHintIndex, pressedHintIndex != index {
        HintPanel.shared.leave(hintAnchor)
        self.pressedHintIndex = nil
      }

      hoveredIndex = index
      needsDisplay = true
      hintAnchor.frame = anchorRect
      HintPanel.shared.hover(view: hintAnchor, tip: HintTip(label: marks[index].label, keys: nil))
    } else if hintAnchor.frame != anchorRect {
      hintAnchor.frame = anchorRect
    }
  }

  private func clearHover() {
    if hoveredIndex != nil {
      hoveredIndex = nil
      needsDisplay = true
    }

    pressedHintIndex = nil
    HintPanel.shared.leave(hintAnchor)
  }

  private func updateFadeMask() {
    let width = bounds.width
    let height = bounds.height

    guard width > 0, height > 0 else { return }

    let topFade = ScrollFadeReach.fade(scrollY)
    let bottomPast = CGFloat(OutlineRailLayoutMath.maxScroll(count: marks.count, viewport: Double(height))) - scrollY
    let bottomFade = ScrollFadeReach.fade(bottomPast)
    let current = [width, height, topFade, bottomFade]

    guard current != lastFade else { return }

    lastFade = current

    // oxlint-disable-next-line visor/comments -- Core Animation unit coordinates follow the layer's geometry flip
    let top: CGFloat = (layer?.isGeometryFlipped ?? isFlipped) ? 0 : 1
    let stops = [0, topFade, max(height - bottomFade, topFade), height]

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    fadeLayer.frame = bounds
    fadeLayer.startPoint = CGPoint(x: 0.5, y: top)
    fadeLayer.endPoint = CGPoint(x: 0.5, y: 1 - top)
    fadeLayer.colors = [
      (topFade > 0 ? NSColor.clear : NSColor.black).cgColor,
      NSColor.black.cgColor,
      NSColor.black.cgColor,
      (bottomFade > 0 ? NSColor.clear : NSColor.black).cgColor,
    ]
    fadeLayer.locations = stops.map { NSNumber(value: min(max($0, 0), height) / height) }
    CATransaction.commit()
  }
}

nonisolated private final class OutlineTickAccessibilityElement: NSAccessibilityElement {
  private let frame: @MainActor @Sendable () -> NSRect
  private let onPress: @MainActor @Sendable () -> Void

  init(
    parent: NSView, label: String, frame: @escaping @MainActor @Sendable () -> NSRect,
    onPress: @escaping @MainActor @Sendable () -> Void
  ) {
    self.frame = frame
    self.onPress = onPress
    super.init()
    setAccessibilityRole(.button)
    setAccessibilityParent(parent)
    setAccessibilityLabel(label)
  }

  override func accessibilityFrame() -> NSRect {
    let frame = frame

    return MainActor.assumeIsolated { frame() }
  }

  override func accessibilityPerformPress() -> Bool {
    let press = onPress

    MainActor.assumeIsolated { press() }

    return true
  }
}
