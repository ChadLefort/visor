import AppKit
import QuartzCore
import SwiftUI

extension HistorySwipeStageView {
  func captureSnapshot() -> HistorySnapshot? {
    #if DEBUG
      let started = CACurrentMediaTime()
    #endif

    guard let window, !bounds.isEmpty, let target = captureTarget() else { return nil }

    let captureRect = convert(bounds, to: target).intersection(target.bounds).integral

    guard captureRect.width >= 8, captureRect.height >= 8 else { return nil }

    let wasHidden = isHidden
    let wasBlurHidden = behindBlur.isHidden
    var hiddenSDF: [CALayer] = []

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    isHidden = true
    behindBlur.isHidden = true
    layer?.isHidden = true

    if let targetLayer = target.layer { Self.hideSDFLayers(in: targetLayer, hidden: &hiddenSDF) }

    CATransaction.commit()
    defer {
      CATransaction.begin()
      CATransaction.setDisableActions(true)

      for sdf in hiddenSDF { sdf.isHidden = false }

      isHidden = wasHidden
      behindBlur.isHidden = wasBlurHidden
      layer?.isHidden = wasHidden
      CATransaction.commit()
    }

    guard let rep = target.bitmapImageRepForCachingDisplay(in: captureRect) else { return nil }

    effectiveAppearance.performAsCurrentDrawingAppearance {
      target.cacheDisplay(in: captureRect, to: rep)
    }

    guard let image = rep.cgImage else { return nil }

    let scale =
      captureRect.width > 0 ? CGFloat(image.width) / captureRect.width : max(window.backingScaleFactor, 1)

    #if DEBUG
      frameLog.lastCaptureMs = (CACurrentMediaTime() - started) * 1000
    #endif

    return HistorySnapshot(
      image: image, windowRect: target.convert(captureRect, to: nil), scale: scale, isDark: isDarkAppearance)
  }

  private static func hideSDFLayers(in layer: CALayer, hidden: inout [CALayer]) {
    guard !layer.isHidden else { return }

    // oxlint-disable-next-line visor/comments -- macOS 27 CASDFLayer aborts AppKit cacheDisplay for its cell subtree
    if NSStringFromClass(type(of: layer)) == "CASDFLayer" {
      layer.isHidden = true
      hidden.append(layer)

      return
    }

    guard let sublayers = layer.sublayers else { return }

    for sublayer in sublayers { hideSDFLayers(in: sublayer, hidden: &hidden) }
  }

  func setupLayers() {
    behindBlur.blendingMode = .behindWindow
    behindBlur.material = .underWindowBackground
    behindBlur.state = .active
    behindBlur.isHidden = true
    addSubview(behindBlur)

    // oxlint-disable-next-line visor/comments -- AppKit sorts subview layers above raw sublayers of their parent
    stageContentView.wantsLayer = true
    stageContentView.clipsToBounds = true
    addSubview(stageContentView)

    guard let root = stageContentView.layer else { return }

    // oxlint-disable-next-line visor/comments -- CALayer.frame is undefined once a layer has a transform
    // The sheets and pictures move by transform, so layout places them by bounds and position from their corner,
    // which a transform leaves alone, instead of by frame.
    for moving in [topSheetLayer, topImageLayer, underImageLayer, shadowLayer] { moving.anchorPoint = .zero }

    root.masksToBounds = true
    stageLayer.masksToBounds = true
    root.addSublayer(stageLayer)
    stageLayer.addSublayer(backdropLayer)

    underClipLayer.masksToBounds = true
    underImageLayer.contentsGravity = .resize
    underDimLayer.backgroundColor = NSColor.black.cgColor
    underClipLayer.addSublayer(underImageLayer)
    underClipLayer.addSublayer(underDimLayer)
    stageLayer.addSublayer(underClipLayer)

    chevronLayer.isHidden = true
    chevronLayer.contentsGravity = .resizeAspect
    stageLayer.addSublayer(chevronLayer)

    shadowLayer.startPoint = CGPoint(x: 0, y: 0.5)
    shadowLayer.endPoint = CGPoint(x: 1, y: 0.5)
    shadowLayer.locations = [0, 0.35, 0.65, 0.85, 1]
    stageLayer.addSublayer(shadowLayer)

    topSheetLayer.masksToBounds = true
    topImageLayer.contentsGravity = .resize
    topSheetLayer.addSublayer(topImageLayer)
    topSheetLayer.addSublayer(topEdgeLineLayer)
    stageLayer.addSublayer(topSheetLayer)
  }

  func configureSheets(
    direction: HistoryDirection, current: HistorySnapshot, destination: HistorySnapshot?,
    hasDestination: Bool, reduceMotion: Bool
  ) {
    let dark = isDarkAppearance
    let opacity = NSWorkspace.shared.accessibilityDisplayShouldReduceTransparency ? 1.0 : WindowLook.shared.opacity

    hasDestinationSnapshot = destination != nil
    behindBlur.isHidden = opacity >= 0.999

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    effectiveAppearance.performAsCurrentDrawingAppearance {
      backdropLayer.backgroundColor = NSColor(Palette.bg.opacity(opacity)).cgColor
      shadowLayer.colors = HistorySwipeArtwork.shadowColors(dark: dark)
      topEdgeLineLayer.backgroundColor = (dark ? NSColor.white : NSColor.black).cgColor
    }

    if reduceMotion || !hasDestination || direction == .back {
      topSnapshot = current
      underSnapshot = destination
    } else {
      topSnapshot = destination
      underSnapshot = current
    }

    topImageLayer.contents = topSnapshot?.image
    topImageLayer.contentsScale = topSnapshot?.scale ?? 1
    underImageLayer.contents = underSnapshot?.image
    underImageLayer.contentsScale = underSnapshot?.scale ?? 1

    topSheetLayer.isHidden = topSnapshot == nil
    underClipLayer.isHidden = underSnapshot == nil
    shadowLayer.isHidden = reduceMotion || topSnapshot == nil
    topEdgeLineLayer.isHidden = reduceMotion || topSnapshot == nil
    chevronLayer.isHidden = true
    layoutStageLayers()
    CATransaction.commit()
  }

  func layoutStageLayers() {
    let size = bounds.size

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    stageLayer.frame = CGRect(origin: .zero, size: size)
    backdropLayer.frame = CGRect(origin: .zero, size: size)
    underDimLayer.frame = CGRect(origin: .zero, size: size)
    Self.place(shadowLayer, at: CGRect(x: 0, y: 0, width: HistorySwipePhysics.shadowWidth, height: size.height))
    Self.place(topSheetLayer, at: CGRect(origin: .zero, size: size))
    topEdgeLineLayer.frame = CGRect(x: 0, y: 0, width: 1, height: size.height)

    // oxlint-disable-next-line visor/comments -- each page's stage starts at its own height under the toolbar
    // A stage changes size when the page under it changes, so the pictures keep the place in the window they were
    // taken from and stay lined up with the live page they stand in for.
    if let topSnapshot { Self.place(topImageLayer, at: convert(topSnapshot.windowRect, from: nil)) }

    if let underSnapshot { Self.place(underImageLayer, at: convert(underSnapshot.windowRect, from: nil)) }

    if underImageLayer.contents == nil { underClipLayer.frame = CGRect(origin: .zero, size: size) }

    CATransaction.commit()
  }

  func applySheets(topX: CGFloat, direction: HistoryDirection, hasDestination: Bool, armed: Bool) {
    let size = bounds.size
    let metrics = HistorySwipePhysics.metrics(topX: topX, width: size.width, hasDestination: hasDestination)

    CATransaction.begin()
    CATransaction.setDisableActions(true)

    if hasDestination && !hasDestinationSnapshot && direction == .forward {
      let progress = max(0, min(1, 1 - metrics.open))
      let shift = -HistorySwipePhysics.rubberBand(progress * size.width * 0.25, limit: size.width, maxTravel: 32)

      topSheetLayer.isHidden = true
      shadowLayer.isHidden = true
      underClipLayer.isHidden = false
      underClipLayer.frame = CGRect(origin: .zero, size: size)
      underImageLayer.transform = CATransform3DMakeTranslation(shift, 0, 0)
      underDimLayer.opacity = Float(progress) * 0.14
      updateFallbackChevron(direction: .forward, gap: size.width - topX, armed: armed)
      CATransaction.commit()

      return
    }

    topSheetLayer.isHidden = false
    topSheetLayer.opacity = 1
    topSheetLayer.transform = CATransform3DMakeTranslation(metrics.topX, 0, 0)

    if hasDestination && hasDestinationSnapshot {
      underClipLayer.isHidden = false
      underClipLayer.frame = CGRect(x: 0, y: 0, width: metrics.underClipWidth, height: size.height)
      underImageLayer.transform = CATransform3DMakeTranslation(metrics.underX, 0, 0)
      underDimLayer.opacity = metrics.dimOpacity
      chevronLayer.isHidden = true
    } else {
      underClipLayer.isHidden = true

      if hasDestination && direction == .back {
        updateFallbackChevron(direction: .back, gap: metrics.topX, armed: armed)
      } else {
        chevronLayer.isHidden = true
      }
    }

    shadowLayer.isHidden = metrics.shadowOpacity <= 0.001
    shadowLayer.opacity = metrics.shadowOpacity
    shadowLayer.transform = CATransform3DMakeTranslation(metrics.topX - HistorySwipePhysics.shadowWidth, 0, 0)
    topEdgeLineLayer.isHidden = metrics.edgeOpacity <= 0.001
    topEdgeLineLayer.opacity = metrics.edgeOpacity
    CATransaction.commit()
  }

  func applyCrossfade(topOpacity: Float) {
    let size = bounds.size

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    topSheetLayer.isHidden = false
    topSheetLayer.transform = CATransform3DIdentity
    topSheetLayer.opacity = topOpacity
    underClipLayer.isHidden = !hasDestinationSnapshot
    underClipLayer.frame = CGRect(origin: .zero, size: size)
    underImageLayer.transform = CATransform3DIdentity
    underDimLayer.opacity = 0
    shadowLayer.isHidden = true
    topEdgeLineLayer.isHidden = true
    chevronLayer.isHidden = true
    CATransaction.commit()
  }

  func showStage() {
    if isHidden { isHidden = false }
  }

  func startLink() {
    if link == nil {
      let next = displayLink(target: self, selector: #selector(tick(_:)))

      next.add(to: .main, forMode: .common)
      link = next
    }

    link?.isPaused = false
  }

  func tearDown() {
    #if DEBUG
      frameLog.finishIfActive()
    #endif
    link?.invalidate()
    link = nil
    mode = .idle
    hasDestinationSnapshot = false
    topSnapshot = nil
    underSnapshot = nil
    isHidden = true
    behindBlur.isHidden = true

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    topImageLayer.contents = nil
    underImageLayer.contents = nil
    topSheetLayer.transform = CATransform3DIdentity
    underImageLayer.transform = CATransform3DIdentity
    shadowLayer.transform = CATransform3DIdentity
    chevronLayer.isHidden = true
    CATransaction.commit()
  }

  @objc private func tick(_ displayLink: CADisplayLink) {
    #if DEBUG
      frameLog.record(timestamp: displayLink.timestamp, targetTimestamp: displayLink.targetTimestamp)
    #endif

    switch mode {
    case .idle, .interactive:
      return
    case .spring(var state):
      let start = state.started ?? displayLink.timestamp

      if state.started == nil {
        state.started = start
        mode = .spring(state)
      }

      let eval = state.spring.evaluate(at: max(0, displayLink.timestamp - start))

      applySheets(
        topX: eval.position, direction: state.direction, hasDestination: state.hasDestination, armed: state.committing)

      if eval.settled { finishFlight(committing: state.committing, onCommit: state.onCommit) }
    case .fade(var state):
      let start = state.started ?? displayLink.timestamp

      if state.started == nil {
        state.started = start
        mode = .fade(state)
      }

      let part = min(max(0, displayLink.timestamp - start) / max(state.duration, 0.01), 1)
      let eased = Float(1 - pow(1 - part, 3))

      applyCrossfade(topOpacity: state.fromOpacity + (state.toOpacity - state.fromOpacity) * eased)

      if part >= 1 { finishFlight(committing: state.committing, onCommit: state.onCommit) }
    case .settling(let state):
      settle(state, at: displayLink.timestamp, refresh: displayLink.targetTimestamp - displayLink.timestamp)
    }
  }

  private func finishFlight(committing: Bool, onCommit: (() -> Void)?) {
    #if DEBUG
      frameLog.markFlightEnd()
    #endif

    if committing {
      #if DEBUG
        let started = CACurrentMediaTime()
      #endif
      onCommit?()
      #if DEBUG
        frameLog.commitMs = (CACurrentMediaTime() - started) * 1000
      #endif

      if hasDestinationSnapshot {
        mode = .settling(SettleState())
        startLink()

        return
      }
    }

    tearDown()
  }

  private func settle(_ state: SettleState, at now: CFTimeInterval, refresh: CFTimeInterval) {
    let started = state.started ?? now
    let onTime = state.last.map { now - $0 <= max(refresh, 1.0 / 240) * 1.5 } ?? false
    let calm = onTime ? state.calm + 1 : 0
    let elapsed = now - started

    if elapsed >= SettleState.most || (elapsed >= SettleState.least && calm >= SettleState.calmFrames) {
      return tearDown()
    }

    mode = .settling(SettleState(started: started, last: now, calm: calm))
  }

  private static func place(_ layer: CALayer, at rect: CGRect) {
    layer.bounds = CGRect(origin: .zero, size: rect.size)
    layer.position = rect.origin
  }

  private func updateFallbackChevron(direction: HistoryDirection, gap: CGFloat, armed: Bool) {
    let size: CGFloat = 36
    let visible = gap > 8

    chevronLayer.isHidden = !visible

    guard visible else { return }

    let key = "\(direction)-\(armed)-\(isDarkAppearance)"

    if lastChevronKey != key {
      lastChevronKey = key
      chevronLayer.contents = HistorySwipeArtwork.chevron(
        direction: direction, armed: armed, size: size, scale: window?.backingScaleFactor ?? 2)
    }

    let x: CGFloat =
      direction == .back
      ? min(max(gap * 0.5 - size * 0.5, 12), 40)
      : max(bounds.width - min(max(gap * 0.5 + size * 0.5, size + 12), size + 40), bounds.width - size - 40)

    chevronLayer.frame = CGRect(x: x.rounded(), y: ((bounds.height - size) * 0.5).rounded(), width: size, height: size)
    chevronLayer.opacity = Float(min(gap / 40, 1))
  }

  private func captureTarget() -> NSView? {
    var current: NSView? = superview

    while let view = current {
      if view is PaneContainerView { return view }

      if view.superview is NSSplitView { return view }

      current = view.superview
    }

    guard let contentView = window?.contentView else { return nil }

    if let detail = Self.findSplitDetail(in: contentView) {
      let rect = convert(bounds, to: detail).intersection(detail.bounds)

      if rect.width >= bounds.width - 2, rect.height >= 8 { return detail }
    }

    return contentView
  }

  private static func findSplitDetail(in root: NSView) -> NSView? {
    if let split = root as? NSSplitView, split.isVertical, let detail = split.arrangedSubviews.last, !detail.isHidden {
      return detail
    }

    for subview in root.subviews where !subview.isHidden {
      if let found = findSplitDetail(in: subview) { return found }
    }

    return nil
  }
}

enum HistorySwipeArtwork {
  static func shadowColors(dark: Bool) -> [CGColor] {
    let alphas: [CGFloat] = dark ? [0, 0.04, 0.12, 0.24, 0.38] : [0, 0.02, 0.07, 0.14, 0.22]

    return alphas.map { NSColor.black.withAlphaComponent($0).cgColor }
  }

  static func chevron(direction: HistoryDirection, armed: Bool, size: CGFloat, scale: CGFloat) -> CGImage? {
    guard Int((size * scale).rounded()) > 0 else { return nil }

    let image = NSImage(size: CGSize(width: size, height: size), flipped: false) { rect in
      let circle = NSBezierPath(ovalIn: rect.insetBy(dx: 1, dy: 1))

      (armed ? NSColor(Palette.accent) : NSColor(Palette.panel).withAlphaComponent(0.92)).setFill()
      circle.fill()

      if !armed {
        NSColor(Palette.border).setStroke()
        circle.lineWidth = 1
        circle.stroke()
      }

      let symbolName = direction == .back ? "chevron.left" : "chevron.right"
      let config = NSImage.SymbolConfiguration(pointSize: 15, weight: .semibold)

      if let symbol = NSImage(systemSymbolName: symbolName, accessibilityDescription: nil)?
        .withSymbolConfiguration(config)
      {
        let tint = armed ? NSColor(Palette.bg) : NSColor(Palette.text)
        let tinted = NSImage(size: symbol.size, flipped: false) { symRect in
          symbol.draw(in: symRect)
          tint.set()
          symRect.fill(using: .sourceAtop)

          return true
        }
        let x = (rect.width - symbol.size.width) * 0.5
        let y = (rect.height - symbol.size.height) * 0.5

        tinted.draw(in: CGRect(x: x, y: y, width: symbol.size.width, height: symbol.size.height))
      }

      return true
    }
    var proposed = CGRect(origin: .zero, size: CGSize(width: size, height: size))

    return image.cgImage(forProposedRect: &proposed, context: nil, hints: [.ctm: AffineTransform(scale: scale)])
  }
}

#if DEBUG
  struct HistorySwipeFrameLog {
    var kind = ""
    var direction: HistoryDirection = .back
    var hasSnapshot = false
    var size = CGSize.zero
    var scale: CGFloat = 1
    var lastCaptureMs: Double = 0
    var commitMs: Double = 0
    var hapticFired = false
    private var active = false
    private var startedAt: CFTimeInterval = 0
    private var lastTimestamp: CFTimeInterval?
    private var refreshMs: Double = 0
    private var frames: [Double] = []
    private var flightFrameCount = 0

    mutating func begin(
      kind: String, direction: HistoryDirection, hasSnapshot: Bool, size: CGSize, scale: CGFloat
    ) {
      guard Self.path != nil else { return }

      self.kind = kind
      self.direction = direction
      self.hasSnapshot = hasSnapshot
      self.size = size
      self.scale = scale
      commitMs = 0
      hapticFired = false
      active = true
      startedAt = CACurrentMediaTime()
      lastTimestamp = nil
      refreshMs = 0
      flightFrameCount = 0
      frames.removeAll(keepingCapacity: true)
    }

    mutating func markFlightEnd() {
      guard active else { return }

      flightFrameCount = frames.count
    }

    mutating func record(timestamp: CFTimeInterval, targetTimestamp: CFTimeInterval) {
      guard active else { return }

      let refresh = (targetTimestamp - timestamp) * 1000

      if refresh > 0 { refreshMs = refresh }

      if let lastTimestamp { frames.append((timestamp - lastTimestamp) * 1000) }

      lastTimestamp = timestamp
    }

    mutating func finishIfActive() {
      guard active, let path = Self.path else { return }

      active = false

      let refresh = refreshMs > 0 ? refreshMs : 8.33
      let flightCount = flightFrameCount > 0 ? min(flightFrameCount, frames.count) : frames.count
      let flightFrames = Array(frames.prefix(flightCount))
      let flightSorted = flightFrames.sorted()
      let flightDropped = flightFrames.filter { $0 >= refresh * 1.5 }.reduce(0) {
        $0 + max(1, Int(($1 / refresh).rounded()) - 1)
      }
      let sorted = frames.sorted()
      let dropped = frames.filter { $0 >= refresh * 1.5 }.reduce(0) { $0 + max(1, Int(($1 / refresh).rounded()) - 1) }
      let record: [String: Any] = [
        "kind": kind,
        "direction": direction == .back ? "back" : "forward",
        "hasSnapshot": hasSnapshot,
        "haptic": hapticFired,
        "width": Int(size.width.rounded()),
        "height": Int(size.height.rounded()),
        "scale": scale,
        "captureMs": Self.round(lastCaptureMs),
        "commitMs": Self.round(commitMs),
        "durationMs": Self.round((CACurrentMediaTime() - startedAt) * 1000),
        "frames": frames.count,
        "animFrames": flightFrames.count,
        "refreshMs": Self.round(refresh),
        "p50Ms": Self.round(Self.percentile(flightSorted, 0.5)),
        "p95Ms": Self.round(Self.percentile(flightSorted, 0.95)),
        "animWorstMs": Self.round(flightSorted.last ?? 0),
        "animDropped": flightDropped,
        "worstMs": Self.round(sorted.last ?? 0),
        "dropped": dropped,
      ]

      guard var data = try? JSONSerialization.data(withJSONObject: record, options: [.sortedKeys]) else { return }

      data.append(0x0A)

      if let handle = FileHandle(forWritingAtPath: path) {
        handle.seekToEndOfFile()
        handle.write(data)
        handle.closeFile()
      } else {
        try? data.write(to: URL(filePath: path))
      }
    }

    private static var path: String? {
      let value = UserDefaults.standard.string(forKey: "historySwipeLog")

      return value?.isEmpty == false ? value : nil
    }

    private static func percentile(_ sorted: [Double], _ part: Double) -> Double {
      guard !sorted.isEmpty else { return 0 }

      return sorted[min(sorted.count - 1, Int((Double(sorted.count - 1) * part).rounded()))]
    }

    private static func round(_ value: Double) -> Double { (value * 100).rounded() / 100 }
  }
#endif
