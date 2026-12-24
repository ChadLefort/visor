import AppKit
import SwiftUI
import VisorKit

final class TranscriptController: NSViewController, TranscriptShowing {
  static let earlierRowID = "earlier"
  static let slice = 0.0025

  var tapped: () -> Void = {}
  var loadEarlier: () -> Void = {}
  var prewarm: ([String]) -> Void = { _ in }
  var hasEarlier = false
  var loadingEarlier = false

  private let scroll: TranscriptScroll
  private let pool: any TranscriptCellManaging
  private let rows: TranscriptRowFrames
  private var widening = WindowLook.shared.readingWidth
  private let list = TranscriptScrollView()
  private let edge = TranscriptEdgeFade()
  private let document = TranscriptDocument()
  private var ids: [String] = []
  private var indexByID: [String: Int] = [:]
  private var rowKinds: [String: String] = [:]
  private var outlineMarkIDs = Set<String>()
  private var outlineMarkIndices: [Int] = []
  private var typingIndex: Int?
  private var stale = Set<String>()
  private var placed = false
  private var needsArrange = true
  private var across: CGFloat = 0
  private var arrangedIn = CGSize.zero
  private var insets: (top: CGFloat, bottom: CGFloat) = (0, 0)
  private var held: [(id: String, y: CGFloat)]?
  private var owed: CGFloat = 0
  private(set) var following = true
  private var jumping = false
  private var arranging = false
  private var resting = false
  private var deferredFillScheduled = false
  private let glide: TranscriptGlide
  private var measuringAhead = false
  private var shortEarlierScheduled = false
  private var lastScrollY: CGFloat = 0
  private var lastPrewarmIndex = -1000
  private let near: CGFloat = 8

  init(
    scroll: TranscriptScroll, heights: TranscriptRowHeights, pool: any TranscriptCellManaging,
    slideUntil: @escaping () -> CFTimeInterval = { 0 }
  ) {
    self.scroll = scroll
    self.rows = TranscriptRowFrames(
      kept: heights,
      widest: { ReadingColumn.width(in: $0, widening: WindowLook.shared.readingWidth) })
    self.pool = pool
    self.glide = TranscriptGlide(slideUntil: slideUntil)
    super.init(nibName: nil, bundle: nil)
    scroll.owner = self

    if !scroll.atLatest { scroll.atLatest = true }

    if scroll.userScrolling { scroll.userScrolling = false }
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  deinit {
    NotificationCenter.default.removeObserver(self)
  }

  func cleanup() {
    NotificationCenter.default.removeObserver(self)
    pool.removeAll()
  }

  func rest() {
    guard !resting else { return }

    resting = true
    tapped = {}
    loadEarlier = {}
    prewarm = { _ in }
    pool.forgetContent()

    if scroll.owner === self, scroll.userScrolling { scroll.userScrolling = false }

    // oxlint-disable-next-line visor/comments -- AppKit hands the focus to the next key view when the view holding it is hidden
    if let window = view.window, let focused = window.firstResponder as? NSView, focused.isDescendant(of: view) {
      window.makeFirstResponder(nil)
    }

    view.isHidden = true
    trimSoon()
  }

  func wake() {
    guard resting else { return }

    resting = false
    scroll.owner = self
    view.isHidden = false

    for id in ids where pool.hasActive(id) { stale.insert(id) }

    following = true
    jumping = false
    held = nil
    owed = 0
    needsArrange = true
    view.needsLayout = true
    updateScrollState(checkPrefetch: false)
  }

  func releaseRow() -> Bool {
    guard let id = pool.built.first else { return pool.releaseParked() }

    pool.release(id)

    return true
  }

  override func loadView() {
    list.drawsBackground = false
    list.hasVerticalScroller = true
    list.autohidesScrollers = true
    list.automaticallyAdjustsContentInsets = false
    list.documentView = document
    list.contentView.postsBoundsChangedNotifications = true
    list.setAccessibilityIdentifier("transcript")
    list.wantsLayer = true
    list.layer?.mask = edge.layer
    document.laidOut = { [weak self] in
      guard let self, self.needsArrange || self.outgrown else { return }

      self.arrange()
    }
    document.pressed = { [weak self] in self?.tapped() }
    document.leaves = { [weak self] in self?.trimSoon() }
    document.scrolled = { [weak self] motion, count in self?.read(motion, count: count) ?? false }
    document.jumped = { [weak self] forward, sections in self?.jump(forward: forward, sections: sections) }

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

    for id in ids where pool.hasActive(id) { stale.insert(id) }

    across = 0
    needsArrange = true
    view.needsLayout = true
  }

  override func viewDidLayout() {
    super.viewDidLayout()
    fadeEdge()

    if needsArrange || outgrown { arrange() }
  }

  func show(_ next: [String], changed: Set<String>, kinds: [String: String], outlineMarks: Set<String>) {
    rowKinds = kinds

    let marksChanged = outlineMarks != outlineMarkIDs

    if marksChanged { outlineMarkIDs = outlineMarks }

    guard next != ids || !changed.isEmpty else {
      if marksChanged { rebuildOutlineIndices() }

      return
    }

    if next == ids, changed == [TranscriptScroll.typingRow], typesAtTheEnd {
      // oxlint-disable-next-line visor/comments -- SwiftUI reports the cell's new height through onGeometryChange
      // Only the reply typing at the end changed: its cell takes the new text and reports its own height, which
      // `resized` lays out without measuring or arranging the rest.
      let width = rows.rowWidth(across: across)

      bind(TranscriptScroll.typingRow, owner: ownerWidth(in: width))

      return
    }

    if held == nil, !following, placed { held = anchors() }

    let nextSet = Set(next)

    for id in ids where !nextSet.contains(id) {
      pool.recycle(id)
      stale.remove(id)
    }

    rows.forget(changed)

    for id in changed where pool.hasActive(id) { stale.insert(id) }

    ids = next
    rebuildIndexes()
    placed = false
    needsArrange = true

    if view.window != nil && list.contentView.bounds.width > 0 {
      arrange()
    } else {
      document.needsLayout = true
    }
  }

  func inset(top: CGFloat, bottom: CGFloat) {
    guard insets != (top, bottom) else { return }

    if !following { owed += top - insets.top }

    insets = (top, bottom)
    list.scrollerInsets = NSEdgeInsets(top: top, left: 0, bottom: bottom, right: 0)
    fadeEdge()
    needsArrange = true
    document.needsLayout = true
  }

  private func rebuildIndexes() {
    indexByID.removeAll(keepingCapacity: true)
    indexByID.reserveCapacity(ids.count)
    typingIndex = nil

    for (index, id) in ids.enumerated() {
      indexByID[id] = index

      if id == TranscriptScroll.typingRow { typingIndex = index }
    }

    rebuildOutlineIndices()
  }

  private func rebuildOutlineIndices() {
    outlineMarkIndices.removeAll(keepingCapacity: true)

    guard !outlineMarkIDs.isEmpty else { return }

    for (index, id) in ids.enumerated() where outlineMarkIDs.contains(id) {
      outlineMarkIndices.append(index)
    }
  }

  private var outgrown: Bool {
    let size = list.contentView.bounds.size

    return size.width != across || size != arrangedIn
  }

  private func fadeEdge() {
    edge.update(
      list, top: ScrollFadeReach.fade(list.contentView.bounds.minY), bottom: ScrollFadeReach.fade(distanceToBottom),
      insets: insets)
  }

  private var documentHeight: CGFloat { insets.top + rows.height + insets.bottom }

  private var bottomEdge: CGFloat { max(0, documentHeight - list.contentView.bounds.height) }

  private var distanceToBottom: CGFloat { bottomEdge - list.contentView.bounds.minY }

  private func go(to y: CGFloat) {
    let clamped = min(max(y, 0), bottomEdge)

    guard abs(list.contentView.bounds.minY - clamped) > 0.25 else { return }

    list.contentView.setBoundsOrigin(CGPoint(x: 0, y: clamped))
  }

  private func frame(_ index: Int) -> CGRect? { rows.frame(index)?.offsetBy(dx: 0, dy: insets.top) }

  private func anchors() -> [(id: String, y: CGFloat)] {
    let viewport = list.contentView.bounds
    let top = viewport.minY + insets.top

    return rows.indexes(from: top - insets.top, to: viewport.maxY - insets.top).compactMap { index in
      guard ids.indices.contains(index) else { return nil }

      let id = ids[index]

      guard id != Self.earlierRowID, let frame = frame(index), frame.maxY > top else { return nil }

      return (id, frame.minY - viewport.minY)
    }
  }

  private func restore(_ anchors: [(id: String, y: CGFloat)]) {
    for anchor in anchors {
      guard let index = indexByID[anchor.id], let frame = frame(index) else { continue }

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

    guard !resting, !arranging, viewport.width > 0, view.window != nil else { return }

    arranging = true
    arrangedIn = viewport.size
    needsArrange = false
    defer { arranging = false }

    let rewraps = rows.rowWidth(across: viewport.width) != rows.rowWidth(across: across)
    let sliding = glide.holds(viewport.width, after: across) { [weak self] in self?.arrange() }

    if viewport.width != across, !(sliding && rewraps) {
      if rewraps {
        if held == nil, !following, placed { held = anchors() }

        for id in ids where pool.hasActive(id) { stale.insert(id) }
      }

      across = viewport.width
      placed = false
    }

    if !placed {
      rows.place(count: ids.count, across: across) { [ids] in ids[$0] }
      placed = true
    }

    resizeDocument()

    if let held {
      restore(held)
      self.held = nil
    }

    if owed != 0, !following {
      go(to: list.contentView.bounds.minY + owed)
      owed = 0
    }

    if following && !jumping && !scroll.userScrolling { go(to: bottomEdge) }

    measureNearby()

    if owed != 0, !following {
      go(to: list.contentView.bounds.minY + owed)
      owed = 0
    }

    if following && !jumping && !scroll.userScrolling { go(to: bottomEdge) }

    lay()
    fadeEdge()
    updateScrollState(checkPrefetch: true)
    measureAheadSoon()
  }

  private func measureNearby() {
    let budgetStart = CACurrentMediaTime()
    var passes = 0
    var hitBudget = false
    var changed = false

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

      let outcome = fillRange(nearby(), mustMeasure: visibleMargin(), budgetStart: budgetStart)

      hitBudget = outcome.deferred
      changed = outcome.changed
      passes += 1
    } while !hitBudget && passes < 6 && (!placed || changed || owed != 0)

    if !placed {
      rows.place(count: ids.count, across: across) { [ids] in ids[$0] }
      placed = true
    }

    resizeDocument()

    if hitBudget { scheduleDeferredFill() }
  }

  private func visibleMargin() -> Range<Int> {
    let viewport = list.contentView.bounds
    let margin: CGFloat = 180

    return rows.indexes(from: viewport.minY - insets.top - margin, to: viewport.maxY - insets.top + margin)
  }

  private func nearby() -> Range<Int> {
    let viewport = list.contentView.bounds
    let reach = viewport.height * 0.5

    return rows.indexes(from: viewport.minY - insets.top - reach, to: viewport.maxY - insets.top + reach)
  }

  private func fillRange(
    _ range: Range<Int>, mustMeasure: Range<Int>, budgetStart: CFTimeInterval
  ) -> (deferred: Bool, changed: Bool) {
    let width = rows.rowWidth(across: across)
    let owner = ownerWidth(in: width)
    var deferred = false
    var changed = false

    for index in range {
      let id = ids[index]
      let isStale = stale.contains(id)
      let isActive = pool.hasActive(id)

      guard !isActive || isStale else { continue }

      let knownHeight = !isStale && rows.hasHeight(id, across: across)

      if !mustMeasure.contains(index) && (CACurrentMediaTime() - budgetStart) > Self.slice {
        deferred = true

        continue
      }

      stale.remove(id)
      bind(id, owner: owner)

      guard !knownHeight else { continue }

      guard let rawHeight = pool.measure(id: id, width: width) else { continue }

      if take(rounded(rawHeight), at: index, id: id) { changed = true }
    }

    return (deferred, changed)
  }

  private func scheduleDeferredFill() {
    guard !deferredFillScheduled else { return }

    deferredFillScheduled = true
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }

      self.deferredFillScheduled = false
      self.arrange()
    }
  }

  private func take(_ height: CGFloat, at index: Int, id: String) -> Bool {
    guard let result = rows.updateHeight(at: index, id: id, across: across, to: height) else { return false }

    if keepsInPlace(index) { owed += rows.growth(from: result.old, to: height) }

    if result.needsPlace { placed = false }

    return true
  }

  private func resizeDocument() {
    let size = CGSize(width: across, height: max(documentHeight, list.contentView.bounds.height))

    if document.frame.size != size { document.setFrameSize(size) }
  }

  private func around(_ screens: CGFloat) -> Range<Int> {
    let viewport = list.contentView.bounds
    let reach = viewport.height * screens

    return rows.indexes(from: viewport.minY - insets.top - reach, to: viewport.maxY - insets.top + reach)
  }

  private func measureAheadSoon() {
    guard !measuringAhead, !scroll.userScrolling, !jumping, nextUnmeasured() != nil else { return }

    measuringAhead = true
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }

      self.measuringAhead = false
      self.measureAhead()
    }
  }

  private func nextUnmeasured() -> Int? {
    let ahead = around(4)
    let shown = nearby()
    let middle = (shown.lowerBound + shown.upperBound) / 2

    return ahead.filter { ids[$0] != Self.earlierRowID && !rows.hasHeight(ids[$0], across: across) }
      .min { abs($0 - middle) < abs($1 - middle) }
  }

  private func measureAhead() {
    guard !resting, !scroll.userScrolling, !jumping, !arranging, view.window != nil, across > 0 else { return }

    let started = CACurrentMediaTime()
    let width = rows.rowWidth(across: across)
    let owner = ownerWidth(in: width)

    while CACurrentMediaTime() - started < 0.004, let index = nextUnmeasured() {
      let id = ids[index]

      bind(id, owner: owner)

      guard let height = pool.measure(id: id, width: width) else { break }

      _ = take(rounded(height), at: index, id: id)
    }

    arrange()
  }

  /// Once the frame without the transcript has left, lets go of the rows it won't need first when it's back.
  private func trimSoon() {
    let holding = Set(pool.built.filter { pool.view(for: $0).map(holdsAttention) == true })

    afterCommit { [weak self] in self?.trim(holding) }
  }

  private func trim(_ holding: Set<String>) {
    guard view.window == nil || resting, placed else { return }

    let started = CACurrentMediaTime()
    var unneeded = TranscriptTrim.unneeded(pool.built, at: indexByID, near: nearby(), holding: holding)[...]

    while CACurrentMediaTime() - started < Self.slice {
      if let id = unneeded.popFirst() { pool.release(id) } else if !pool.releaseParked() { return }
    }

    DispatchQueue.main.async { [weak self] in self?.trim(holding) }
  }

  private func holdsAttention(_ row: NSView) -> Bool {
    if row.window?.firstResponder === row || (row as? NSTextView).map({ $0.selectedRange().length > 0 }) == true {
      return true
    }

    return row.subviews.contains(where: holdsAttention)
  }

  private func lay() {
    let kept = around(1.75)

    // oxlint-disable-next-line visor/comments -- removing a hosting view closes its sheet or drag
    if view.window?.attachedSheet == nil {
      let focused = view.window?.firstResponder as? NSView

      pool.recycleOutside(keeping: { [indexByID] id in indexByID[id].map(kept.contains) == true }, focused: focused)
    }

    pool.frameAll { [indexByID] id in indexByID[id].flatMap(frame) }
  }

  private func ownerWidth(in row: CGFloat) -> CGFloat? {
    ReadingColumn.ownerWidth(in: row, widening: widening)
  }

  private func rounded(_ height: CGFloat) -> CGFloat {
    let scale = max(1, view.window?.backingScaleFactor ?? 2)

    return (height * scale).rounded(.up) / scale
  }
}

extension TranscriptController {
  private func resized(_ id: String, to height: CGFloat) {
    guard let view = pool.view(for: id), abs(view.frame.width - rows.rowWidth(across: across)) < 0.5,
      let index = indexByID[id], take(rounded(height), at: index, id: id)
    else { return }

    if id == TranscriptScroll.typingRow, typesAtTheEnd, placed, let rect = frame(index) {
      view.frame = rect
      resizeDocument()
      go(to: bottomEdge)
      fadeEdge()

      return
    }

    needsArrange = true
    document.needsLayout = true
  }

  private func bind(_ id: String, owner: CGFloat?) {
    _ = pool.bind(
      id: id, kind: rowKinds[id] ?? "other", ownerWidth: owner,
      onResize: { [weak self] rowID, height in self?.resized(rowID, to: height) }, in: self, document: document)
  }

  private var typesAtTheEnd: Bool {
    typingIndex == ids.count - 1 && pool.hasActive(TranscriptScroll.typingRow) && following && !jumping
      && !scroll.userScrolling && !arranging && !resting && view.window != nil
  }

  func toLatest() {
    following = true
    updateScrollState(checkPrefetch: false)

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
    guard let index = indexByID[id], let frame = frame(index) else { return }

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

  func scroll(by motion: VimMotion) { _ = read(motion, count: 1) }

  func read(_ motion: VimMotion, count: Int) -> Bool {
    jumping = false
    held = nil

    guard motion != .last else {
      toLatest()

      return true
    }

    return VimScroller.scroll(list, by: motion, count: count)
  }

  func jump(forward: Bool, sections: Bool) {
    let top = list.contentView.bounds.minY + insets.top
    let marks = sections ? outlineMarkIndices : Array(ids.indices)
    let tops = marks.compactMap { frame($0)?.minY }
    let landing = forward ? tops.first { $0 > top + 4 } : tops.last { $0 < top - 4 }

    guard let landing else { return }

    jumping = false
    held = nil
    VimScroller.move(list, to: min(max(landing - insets.top, 0), bottomEdge))
  }

  func focusTranscript() { view.window?.makeFirstResponder(document) }

  private func landed() {
    guard jumping else { return }

    jumping = false
    arrange()
  }

  @objc private func moved() {
    guard !arranging, !resting else { return }

    if !jumping, list.contentView.bounds.size == arrangedIn {
      following = distanceToBottom <= (scroll.userScrolling ? near : 1)
    }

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

  private func updateScrollState(checkPrefetch: Bool) {
    let atLatest = following || distanceToBottom <= near

    if scroll.atLatest != atLatest { scroll.atLatest = atLatest }

    let viewport = list.contentView.bounds
    let typingVisible = typingIndex.flatMap(frame).map { $0.intersects(viewport) } ?? true

    if scroll.typingVisible != typingVisible { scroll.typingVisible = typingVisible }

    let line = viewport.minY + (viewport.height - insets.top - insets.bottom) / 3
    let readingIndex = rows.indexes(from: line, to: line).first
    let mark = readingIndex.flatMap(activeOutlineMark)

    if scroll.readingMark != mark { scroll.readingMark = mark }

    if checkPrefetch {
      checkEarlierPrefetch(viewport: viewport)
      triggerPrewarm(around: readingIndex)
    }
  }

  private func activeOutlineMark(at readingIndex: Int) -> String? {
    guard !outlineMarkIndices.isEmpty else { return nil }

    var low = 0
    var high = outlineMarkIndices.count

    while low < high {
      let mid = (low + high) / 2

      if outlineMarkIndices[mid] <= readingIndex { low = mid + 1 } else { high = mid }
    }

    let chosen = low > 0 ? outlineMarkIndices[low - 1] : outlineMarkIndices[0]

    return ids.indices.contains(chosen) ? ids[chosen] : nil
  }

  private func checkEarlierPrefetch(viewport: CGRect) {
    let currentY = viewport.minY
    let scrollingUp = currentY < lastScrollY - 0.5

    lastScrollY = currentY

    guard hasEarlier, !loadingEarlier, !jumping else { return }

    if bottomEdge <= 1, !ids.isEmpty, placed {
      guard !shortEarlierScheduled else { return }

      shortEarlierScheduled = true
      DispatchQueue.main.async { [weak self] in
        guard let self else { return }

        self.shortEarlierScheduled = false

        if self.hasEarlier && !self.loadingEarlier && self.bottomEdge <= 1 { self.loadEarlier() }
      }

      return
    }

    guard !following else { return }

    let reach = CGFloat(EarlierMessagesRules.shared.prefetchReach(in: Double(viewport.height)))

    if currentY < reach && (scrollingUp || currentY < insets.top + 80) { loadEarlier() }
  }

  private func triggerPrewarm(around readingIndex: Int?) {
    guard let readingIndex, abs(readingIndex - lastPrewarmIndex) >= 12 else { return }

    lastPrewarmIndex = readingIndex

    let start = max(0, readingIndex - 32)
    let end = min(ids.count, readingIndex + 24)

    guard start < end else { return }

    prewarm(Array(ids[start..<end]))
  }
}

private final class TranscriptScrollView: NSScrollView {
  // oxlint-disable-next-line visor/comments -- AppKit walks every subview of a view that answers mouseDownCanMoveWindow during _resetDragMargins
  override var mouseDownCanMoveWindow: Bool { false }
}
