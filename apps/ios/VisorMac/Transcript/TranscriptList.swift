import AppKit
import SwiftUI
import VisorKit

struct TranscriptList<Entry: Identifiable & Equatable, Cell: View>: NSViewControllerRepresentable
where Entry.ID == String {
  let entries: [Entry]
  let scroll: TranscriptScroll
  let insets: EdgeInsets
  let tapped: () -> Void
  @ViewBuilder let cell: (Entry) -> Cell

  func makeCoordinator() -> TranscriptEntries<Entry> { TranscriptEntries() }

  func makeNSViewController(context: Context) -> TranscriptController { TranscriptController(scroll: scroll) }

  func updateNSViewController(_ controller: TranscriptController, context: Context) {
    let shown = context.coordinator.take(entries)
    let byId = context.coordinator.entries

    controller.tapped = tapped
    controller.content = { id in byId[id].map { AnyView(cell($0)) } ?? AnyView(EmptyView()) }
    controller.inset(top: insets.top, bottom: insets.bottom)
    controller.widen(to: WindowLook.shared.readingWidth)
    controller.show(shown.ids, changed: shown.changed)
  }
}

final class TranscriptController: NSViewController, TranscriptShowing {
  var tapped: () -> Void = {}
  var content: (String) -> AnyView = { _ in AnyView(EmptyView()) }
  private let scroll: TranscriptScroll
  private static let pad = (top: Space.lg, bottom: Space.xl)
  private let rows = TranscriptRowFrames(
    top: pad.top, side: ReadingColumn.side, bottom: pad.bottom, keepsWidths: false, spacing: Space.xl,
    widest: ReadingColumn.width(in:))
  private var widening = WindowLook.shared.readingWidth
  private let list = NSScrollView()
  // oxlint-disable-next-line visor/comments -- the macOS toolbar does not fade AppKit scroll views
  /// The window's toolbar doesn't fade an AppKit scroll view as it does SwiftUI's, so rows blur and fade out over the
  /// bars above the transcript and before the composer's stack below it, showing the window's glass there.
  private let edge = CAGradientLayer()
  private let blurs = (top: EdgeBlur(solidAtTop: true), bottom: EdgeBlur(solidAtTop: false))
  private let document = TranscriptDocument()
  private var hosted: [String: TranscriptRow] = [:]
  private var ids: [String] = []
  private var stale = Set<String>()
  private var placed = false
  private var across: CGFloat = 0
  private var insets: (top: CGFloat, bottom: CGFloat) = (0, 0)
  private var held: [(id: String, y: CGFloat)]?
  private var owed: CGFloat = 0
  private var following = true
  private var jumping = false
  private var arranging = false
  private let near: CGFloat = 8

  init(scroll: TranscriptScroll) {
    self.scroll = scroll
    super.init(nibName: nil, bundle: nil)
    scroll.owner = self
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override func loadView() {
    list.drawsBackground = false
    list.hasVerticalScroller = true
    list.autohidesScrollers = true
    list.automaticallyAdjustsContentInsets = false
    list.documentView = document
    list.contentView.postsBoundsChangedNotifications = true
    list.setAccessibilityIdentifier("transcript")
    list.wantsLayer = true
    edge.colors = [NSColor.clear.cgColor, NSColor.black.cgColor, NSColor.black.cgColor, NSColor.clear.cgColor]
    list.layer?.mask = edge
    list.addSubview(blurs.top)
    list.addSubview(blurs.bottom)
    document.laidOut = { [weak self] in self?.arrange() }
    document.pressed = { [weak self] in self?.tapped() }

    let center = NotificationCenter.default

    center.addObserver(
      self, selector: #selector(moved), name: NSView.boundsDidChangeNotification, object: list.contentView)
    center.addObserver(
      self, selector: #selector(liveScrollStarted), name: NSScrollView.willStartLiveScrollNotification, object: list)
    center.addObserver(
      self, selector: #selector(liveScrollEnded), name: NSScrollView.didEndLiveScrollNotification, object: list)
    view = list
  }

  func widen(to next: Double) {
    guard next != widening else { return }

    widening = next
    across = 0
    view.needsLayout = true
  }

  override func viewDidLayout() {
    super.viewDidLayout()
    fadeEdge()
    arrange()
  }

  func show(_ next: [String], changed: Set<String>) {
    guard next != ids || !changed.isEmpty else { return }

    if held == nil, !following, placed { held = anchors() }

    let removed = Set(ids).subtracting(next)

    rows.forget(changed.subtracting(hosted.keys))
    stale.formUnion(changed.intersection(hosted.keys))
    ids = next
    placed = false

    for id in removed { drop(id) }

    document.needsLayout = true
  }

  func inset(top: CGFloat, bottom: CGFloat) {
    guard insets != (top, bottom) else { return }

    if !following { owed += top - insets.top }

    insets = (top, bottom)
    list.scrollerInsets = NSEdgeInsets(top: top, left: 0, bottom: bottom, right: 0)
    fadeEdge()
    document.needsLayout = true
  }

  private func fadeEdge() {
    let height = list.bounds.height

    guard height > 0 else { return }

    // oxlint-disable-next-line visor/comments -- Core Animation unit coordinates in unflipped views
    // A layer's unit space starts at the bottom of a view that isn't flipped.
    let top: CGFloat = list.isFlipped ? 0 : 1

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    edge.frame = list.bounds
    edge.startPoint = CGPoint(x: 0.5, y: top)
    edge.endPoint = CGPoint(x: 0.5, y: 1 - top)
    let fade = Self.pad
    let shown = max(insets.top + fade.top, height - insets.bottom)
    let stops = [insets.top, insets.top + fade.top, max(shown - fade.bottom, insets.top + fade.top), shown]

    edge.locations = stops.map { NSNumber(value: min(max($0, 0), height) / height) }
    CATransaction.commit()
    blurs.top.frame = band(stops[0], stops[1], in: height)
    blurs.bottom.frame = band(stops[2], stops[3], in: height)
  }

  private func band(_ from: CGFloat, _ to: CGFloat, in height: CGFloat) -> CGRect {
    CGRect(x: 0, y: list.isFlipped ? from : height - to, width: list.bounds.width, height: max(to - from, 0))
  }

  func toLatest() {
    following = true
    updateAtLatest()

    let viewport = list.contentView.bounds

    guard abs(distanceToBottom) > 0.25, !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion else {
      jumping = false
      arrange()

      return
    }

    jumping = true

    if distanceToBottom > viewport.height {
      go(to: bottomEdge - viewport.height)
      arrange()
    }

    NSAnimationContext.runAnimationGroup { motion in
      motion.duration = 0.3
      motion.allowsImplicitAnimation = true
      list.contentView.animator().setBoundsOrigin(CGPoint(x: 0, y: bottomEdge))
    } completionHandler: { [weak self] in
      MainActor.assumeIsolated { self?.landed() }
    }
  }

  func show(_ id: String) {
    guard let index = ids.firstIndex(of: id), let frame = frame(index) else { return }

    jumping = false
    following = false
    held = nil

    let target = min(max(frame.minY - insets.top - Space.md, 0), bottomEdge)

    guard !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion else {
      go(to: target)
      arrange()

      return
    }

    NSAnimationContext.runAnimationGroup { motion in
      motion.duration = 0.3
      motion.allowsImplicitAnimation = true
      list.contentView.animator().setBoundsOrigin(CGPoint(x: 0, y: target))
    } completionHandler: { [weak self] in
      MainActor.assumeIsolated { self?.arrange() }
    }
  }

  private func landed() {
    guard jumping else { return }

    jumping = false
    arrange()
  }

  @objc private func moved() {
    guard !arranging else { return }

    if !jumping { following = distanceToBottom <= (scroll.userScrolling ? near : 1) }

    arrange()
  }

  @objc private func liveScrollStarted() {
    if jumping {
      jumping = false
      NSAnimationContext.runAnimationGroup { motion in
        motion.duration = 0
        list.contentView.animator().setBoundsOrigin(list.contentView.bounds.origin)
      }
    }

    following = false

    if !scroll.userScrolling { scroll.userScrolling = true }
  }

  @objc private func liveScrollEnded() {
    if scroll.userScrolling { scroll.userScrolling = false }

    following = distanceToBottom <= near
    arrange()
  }

  private var documentHeight: CGFloat { insets.top + rows.height + insets.bottom }

  private var bottomEdge: CGFloat { max(0, documentHeight - list.contentView.bounds.height) }

  private var distanceToBottom: CGFloat { bottomEdge - list.contentView.bounds.minY }

  private func go(to y: CGFloat) {
    let clamped = min(max(y, 0), bottomEdge)

    guard abs(list.contentView.bounds.minY - clamped) > 0.25 else { return }

    list.contentView.setBoundsOrigin(CGPoint(x: 0, y: clamped))
    list.reflectScrolledClipView(list.contentView)
  }

  private func frame(_ index: Int) -> CGRect? { rows.frame(index)?.offsetBy(dx: 0, dy: insets.top) }

  private func anchors() -> [(id: String, y: CGFloat)] {
    let viewport = list.contentView.bounds
    let top = viewport.minY + insets.top

    return rows.indexes(from: top - insets.top, to: viewport.maxY - insets.top).compactMap { index in
      guard index > 0, ids.indices.contains(index), let frame = frame(index), frame.maxY > top else { return nil }

      return (ids[index], frame.minY - viewport.minY)
    }
  }

  private func restore(_ anchors: [(id: String, y: CGFloat)]) {
    for anchor in anchors {
      guard let index = ids.firstIndex(of: anchor.id), let frame = frame(index) else { continue }

      go(to: frame.minY - anchor.y)

      return
    }
  }

  private func keepsInPlace(_ index: Int) -> Bool {
    guard !following, let frame = frame(index) else { return false }

    return frame.minY < list.contentView.bounds.minY + insets.top - 0.5
  }

  private func arrange() {
    let viewport = list.contentView.bounds

    guard !arranging, viewport.width > 0, view.window != nil else { return }

    arranging = true
    defer { arranging = false }

    if viewport.width != across {
      if held == nil, !following, placed { held = anchors() }

      across = viewport.width
      stale.formUnion(hosted.keys)
      placed = false
    }

    measureNearby()

    if let held {
      restore(held)
      self.held = nil
    }

    if owed != 0 {
      go(to: list.contentView.bounds.minY + owed)
      owed = 0
    }

    if following && !jumping && !scroll.userScrolling { go(to: bottomEdge) }

    lay()
    updateAtLatest()
  }

  private func measureNearby() {
    var passes = 0

    repeat {
      if !placed {
        rows.place(count: ids.count, across: across) { [ids] in ids[$0] }
        placed = true
      }

      resizeDocument()

      if owed != 0, !following {
        go(to: list.contentView.bounds.minY + owed)
        owed = 0
      }

      passes += 1
    } while measure(nearby()) && passes < 8
  }

  private func nearby() -> Range<Int> {
    let viewport = list.contentView.bounds
    let reach = viewport.height / 2

    return rows.indexes(from: viewport.minY - insets.top - reach, to: viewport.maxY - insets.top + reach)
  }

  private func measure(_ range: Range<Int>) -> Bool {
    var moved = false

    for index in range {
      let id = ids[index]

      guard hosted[id] == nil || stale.contains(id) else { continue }

      let row = hosted[id] ?? host(id)
      let width = rows.rowWidth(across: across)

      stale.remove(id)
      row.rootView = hosting(id)

      let height = rounded(row.sizeThatFits(in: CGSize(width: width, height: .greatestFiniteMagnitude)).height)

      if take(height, at: index, id: id) { moved = true }
    }

    return moved
  }

  private func take(_ height: CGFloat, at index: Int, id: String) -> Bool {
    guard let old = rows.measure(index, id: id, across: across, as: height) else { return false }

    if keepsInPlace(index) { owed += rows.growth(from: old, to: height) }

    placed = false

    return true
  }

  private func resized(_ id: String, to height: CGFloat) {
    guard let row = hosted[id], abs(row.view.frame.width - rows.rowWidth(across: across)) < 0.5,
      let index = ids.lastIndex(of: id), take(rounded(height), at: index, id: id)
    else { return }

    document.needsLayout = true
  }

  private func resizeDocument() {
    let size = CGSize(width: across, height: max(documentHeight, list.contentView.bounds.height))

    if document.frame.size != size { document.setFrameSize(size) }
  }

  private func lay() {
    let range = nearby()
    let viewport = list.contentView.bounds
    let reach = viewport.height * 1.5
    let kept = rows.indexes(from: viewport.minY - insets.top - reach, to: viewport.maxY - insets.top + reach)
    let keeping = Set(kept.map { ids[$0] })

    for index in range {
      guard let row = hosted[ids[index]], let frame = frame(index) else { continue }

      if row.view.frame != frame { row.view.frame = frame }
    }

    // oxlint-disable-next-line visor/comments -- removing a hosting view closes its sheet or drag
    // A row stays while it presents a sheet or holds a selection being dragged, or what it shows would close.
    guard view.window?.attachedSheet == nil else { return }

    let focused = view.window?.firstResponder as? NSView

    for id in hosted.keys where !keeping.contains(id) {
      if let focused, let row = hosted[id], focused.isDescendant(of: row.view) { continue }

      drop(id)
    }
  }

  private func host(_ id: String) -> TranscriptRow {
    let row = TranscriptRow(rootView: AnyView(EmptyView()))

    row.sizingOptions = []
    row.safeAreaRegions = []
    row.view.clipsToBounds = true
    addChild(row)
    document.addSubview(row.view)
    hosted[id] = row

    return row
  }

  private func drop(_ id: String) {
    guard let row = hosted.removeValue(forKey: id) else { return }

    row.view.removeFromSuperview()
    row.removeFromParent()
    stale.remove(id)
  }

  private func ownerWidth(in row: CGFloat) -> CGFloat? {
    widening > 0 ? nil : CGFloat(OwnerMessageWidth.shared.width(in: row))
  }

  private func hosting(_ id: String) -> AnyView {
    let width = rows.rowWidth(across: across)

    return AnyView(
      content(id)
        .id(id)
        .environment(\.ownerMessageWidth, ownerWidth(in: width))
        .frame(maxWidth: .infinity, alignment: .leading)
        .fixedSize(horizontal: false, vertical: true)
        .onGeometryChange(for: CGFloat.self) {
          $0.size.height
        } action: { [weak self] height in
          self?.resized(id, to: height)
        }
        .frame(minHeight: 0, alignment: .top))
  }

  private func rounded(_ height: CGFloat) -> CGFloat {
    let scale = max(1, view.window?.backingScaleFactor ?? 2)

    return (height * scale).rounded(.up) / scale
  }

  private func updateAtLatest() {
    let atLatest = following || distanceToBottom <= near

    if scroll.atLatest != atLatest { scroll.atLatest = atLatest }

    let viewport = list.contentView.bounds
    let typing = ids.lastIndex(of: TranscriptScroll.typingRow).flatMap(frame)
    let typingVisible = typing.map { $0.intersects(viewport) } ?? true

    if scroll.typingVisible != typingVisible { scroll.typingVisible = typingVisible }

    let line = viewport.minY + insets.top + (viewport.height - insets.top - insets.bottom) / 3 - insets.top
    let reading = rows.indexes(from: line, to: line).first.flatMap { ids.indices.contains($0) ? ids[$0] : nil }

    if scroll.readingRow != reading { scroll.readingRow = reading }
  }
}

private final class TranscriptRow: NSHostingController<AnyView> {}

private final class TranscriptDocument: NSView {
  var laidOut: () -> Void = {}
  var pressed: () -> Void = {}

  override var isFlipped: Bool { true }

  override var acceptsFirstResponder: Bool { true }

  override func layout() {
    super.layout()
    laidOut()
  }

  override func mouseDown(with event: NSEvent) {
    window?.makeFirstResponder(self)
    pressed()
    super.mouseDown(with: event)
  }
}

private final class EdgeBlur: NSVisualEffectView {
  init(solidAtTop: Bool) {
    super.init(frame: .zero)
    blendingMode = .withinWindow
    material = .underWindowBackground
    state = .active
    maskImage = NSImage(size: NSSize(width: 1, height: 24), flipped: false) { rect in
      NSGradient(starting: solidAtTop ? .clear : .black, ending: solidAtTop ? .black : .clear)?.draw(
        in: rect, angle: 90)

      return true
    }
    maskImage?.resizingMode = .stretch
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override func hitTest(_ point: NSPoint) -> NSView? { nil }
}
