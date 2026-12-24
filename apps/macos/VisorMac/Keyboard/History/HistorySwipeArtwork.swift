import AppKit
import QuartzCore
@preconcurrency import ScreenCaptureKit
import SwiftUI
import VisorKit
import os

extension HistorySwipeStageView {
  func captureSnapshot() -> HistorySnapshot? {
    guard let window, !bounds.isEmpty, let target = captureTarget() else { return nil }

    let captureRect = convert(bounds, to: target).intersection(target.bounds).integral

    guard captureRect.width >= 8, captureRect.height >= 8 else { return nil }

    let wasHidden = isHidden
    let wasBlurHidden = behindBlur.isHidden
    var leftOut: [CALayer] = []

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    isHidden = true
    behindBlur.isHidden = true
    layer?.isHidden = true

    Self.hideUnseen(under: target, hidden: &leftOut)

    if let targetLayer = target.layer { Self.hideSDFLayers(in: targetLayer, hidden: &leftOut) }

    CATransaction.commit()
    defer {
      CATransaction.begin()
      CATransaction.setDisableActions(true)

      for layer in leftOut { layer.isHidden = false }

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

    return HistorySnapshot(
      image: image, windowRect: target.convert(captureRect, to: nil), scale: scale, isDark: isDarkAppearance)
  }

  // oxlint-disable-next-line visor/comments -- AppKit's cacheDisplay sees only an empty layer where Chromium draws
  /// The pane's picture with a web page's own content in it, which only the window server has. An app may ask for
  /// its own windows without the screen recording permission.
  func captureSnapshot(with web: NSView?) async -> HistorySnapshot? {
    guard let base = captureSnapshot() else { return nil }

    guard let web, let page = await Self.picture(of: web, scale: base.scale) else { return base }

    let size = CGSize(width: base.image.width, height: base.image.height)
    let place = web.convert(web.bounds, to: nil).offsetBy(dx: -base.windowRect.minX, dy: -base.windowRect.minY)

    guard
      let context = CGContext(
        data: nil, width: base.image.width, height: base.image.height, bitsPerComponent: 8, bytesPerRow: 0,
        space: base.image.colorSpace ?? CGColorSpaceCreateDeviceRGB(),
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
    else { return base }

    context.draw(base.image, in: CGRect(origin: .zero, size: size))
    context.draw(page, in: place.applying(CGAffineTransform(scaleX: base.scale, y: base.scale)))

    return context.makeImage().map {
      HistorySnapshot(image: $0, windowRect: base.windowRect, scale: base.scale, isDark: base.isDark)
    } ?? base
  }

  private static func picture(of view: NSView, scale: CGFloat) async -> CGImage? {
    guard let window = view.window else { return nil }

    let rect = view.convert(view.bounds, to: nil)
    let configuration = SCStreamConfiguration()

    configuration.sourceRect = CGRect(
      x: rect.minX, y: window.frame.height - rect.maxY, width: rect.width, height: rect.height)
    configuration.width = Int((rect.width * scale).rounded())
    configuration.height = Int((rect.height * scale).rounded())
    configuration.showsCursor = false
    configuration.ignoreShadowsSingleWindow = true

    do {
      let content = try await SCShareableContent.currentProcess

      guard let own = content.windows.first(where: { $0.windowID == CGWindowID(window.windowNumber) }) else {
        return nil
      }

      return try await SCScreenshotManager.captureImage(
        contentFilter: SCContentFilter(desktopIndependentWindow: own), configuration: configuration)
    } catch {
      Log.browser.error("A page's picture couldn't be taken: \(error.localizedDescription, privacy: .public)")

      return nil
    }
  }

  // oxlint-disable-next-line visor/comments -- AppKit draws every layer under the view into the bitmap, also what a scroll view cuts off
  /// A scroll view's rows out of sight take no part in the picture, which a transcript keeps built for screens
  /// around the shown ones. Only rows that clip what they draw, so none reaches into view from where it lies.
  private static func hideUnseen(under view: NSView, hidden: inout [CALayer]) {
    let clip = view.superview as? NSClipView
    let visible = clip?.documentView === view ? clip?.documentVisibleRect : nil

    for subview in view.subviews where !subview.isHidden {
      guard let visible, subview.clipsToBounds, !subview.frame.intersects(visible), let layer = subview.layer else {
        hideUnseen(under: subview, hidden: &hidden)

        continue
      }

      if !layer.isHidden {
        layer.isHidden = true
        hidden.append(layer)
      }
    }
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
    dotsLayer.magnificationFilter = .nearest
    stageLayer.addSublayer(dotsLayer)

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
    backdropLayer.isHidden = false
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

    dotsLayer.contents = window.map(PaneWindows.shared.isMain) == true ? WindowDotsPicture.shared.image : nil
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

    if let window { dotsLayer.frame = convert(WindowDotsPicture.shared.frame(in: window), from: nil) }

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
    dotsLayer.contents = nil
    topImageLayer.contents = nil
    underImageLayer.contents = nil
    topSheetLayer.transform = CATransform3DIdentity
    underImageLayer.transform = CATransform3DIdentity
    shadowLayer.transform = CATransform3DIdentity
    chevronLayer.isHidden = true
    CATransaction.commit()
  }

  @objc private func tick(_ displayLink: CADisplayLink) {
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
    case .arrow(let state):
      leaveArrow(state, at: displayLink.timestamp)
    case .settling(let state):
      settle(state, at: displayLink.timestamp, refresh: displayLink.targetTimestamp - displayLink.timestamp)
    }
  }

  private func finishFlight(committing: Bool, onCommit: (() -> Void)?) {
    if committing {
      onCommit?()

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

  func updateFallbackChevron(direction: HistoryDirection, gap: CGFloat, armed: Bool, still: Bool = false) {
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

    let inset = still ? 40 : min(max(gap * 0.5 - size * 0.5, 12), 40)
    let x = direction == .back ? inset : bounds.width - size - inset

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
