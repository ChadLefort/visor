import AppKit
import QuartzCore
@preconcurrency import ScreenCaptureKit
import SwiftUI
import VisorKit
import os

extension HistorySwipeStageView {
  private static let strips = 12

  func captureSnapshot() -> HistorySnapshot? {
    captureArea().flatMap { area in draw(area.rect, of: area.target).map { snapshot($0, of: area) } }
  }

  // oxlint-disable-next-line visor/comments -- AppKit's cacheDisplay draws on the main thread
  /// The same picture drawn a strip at a time, with the app free to answer in between, or none once `wanted` says no.
  func captureSnapshot(while wanted: () -> Bool) async -> HistorySnapshot? {
    guard let area = captureArea() else { return nil }

    let height = (area.rect.height / CGFloat(Self.strips)).rounded(.up)
    var context: CGContext?

    for top in stride(from: 0, to: area.rect.height, by: height) {
      await Task.yield()

      guard wanted(), let now = captureArea(), now.target === area.target, now.rect == area.rect else { return nil }

      let strip = CGRect(x: area.rect.minX, y: area.rect.minY + top, width: area.rect.width, height: height)
        .intersection(area.rect)

      guard let image = draw(strip, of: area.target) else { return nil }

      let scale = CGFloat(image.width) / strip.width

      context =
        context
        ?? CGContext(
          data: nil, width: image.width, height: Int((area.rect.height * scale).rounded()), bitsPerComponent: 8,
          bytesPerRow: 0, space: image.colorSpace ?? CGColorSpaceCreateDeviceRGB(),
          bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)

      let below = area.target.isFlipped ? area.rect.maxY - strip.maxY : top

      context?.draw(
        image, in: CGRect(x: 0, y: below * scale, width: CGFloat(image.width), height: CGFloat(image.height)))
    }

    return context?.makeImage().map { snapshot($0, of: area) }
  }

  private struct CaptureArea {
    let target: NSView
    let rect: CGRect
  }

  private func captureArea() -> CaptureArea? {
    guard window != nil, !bounds.isEmpty, let target = captureTarget() else { return nil }

    let rect = convert(bounds, to: target).intersection(target.bounds).integral

    return rect.width >= 8 && rect.height >= 8 ? CaptureArea(target: target, rect: rect) : nil
  }

  private func snapshot(_ image: CGImage, of area: CaptureArea) -> HistorySnapshot {
    HistorySnapshot(
      image: image, windowRect: area.target.convert(area.rect, to: nil),
      scale: CGFloat(image.width) / area.rect.width, isDark: isDarkAppearance)
  }

  // oxlint-disable-next-line visor/comments -- Core Animation sends nested transactions to the screen only with the outermost one
  /// The picture hides layers while it's drawn, which must never reach the screen on a page being looked at.
  private func draw(_ rect: CGRect, of target: NSView) -> CGImage? {
    let wasHidden = isHidden
    let wasBlurHidden = behindBlur.isHidden
    var leftOut: [CALayer] = []
    var clipped: [CALayer] = []

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    isHidden = true
    behindBlur.isHidden = true
    layer?.isHidden = true

    if let targetLayer = target.layer {
      Self.prepare(targetLayer, showing: target.convertToLayer(rect), hidden: &leftOut, clipped: &clipped)
    }

    defer {
      for layer in leftOut { layer.isHidden = false }

      for layer in clipped { layer.masksToBounds = false }

      isHidden = wasHidden
      behindBlur.isHidden = wasBlurHidden
      layer?.isHidden = wasHidden
      CATransaction.commit()
    }

    guard let rep = target.bitmapImageRepForCachingDisplay(in: rect) else { return nil }

    effectiveAppearance.performAsCurrentDrawingAppearance { target.cacheDisplay(in: rect, to: rep) }

    return rep.cgImage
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

  // oxlint-disable-next-line visor/comments -- AppKit goes through every layer under the view, also what a scroll view cuts off
  /// Leaves out what can't show in the picture: a long page's rows out of sight, and the rest of the page while a strip
  /// of it is drawn. Only layers that draw inside their own bounds, so none reaches into view from where it lies.
  private static func prepare(
    _ layer: CALayer, showing shown: CGRect, hidden: inout [CALayer], clipped: inout [CALayer]
  ) {
    guard !layer.isHidden else { return }

    let sublayers = layer.sublayers ?? []
    let contained = layer.masksToBounds || (sublayers.isEmpty && layer.shadowOpacity == 0)

    // oxlint-disable-next-line visor/comments -- macOS 27 CASDFLayer aborts AppKit cacheDisplay for its cell subtree
    if NSStringFromClass(type(of: layer)) == "CASDFLayer" || (contained && !layer.bounds.intersects(shown)) {
      layer.isHidden = true
      hidden.append(layer)

      return
    }

    guard !sublayers.isEmpty else {
      // oxlint-disable-next-line visor/comments -- CALayer.render(in:) blends a translucent layer over the whole picture unless it clips, about 50 ms each in a large Retina window
      if layer.opacity < 1, layer.shadowOpacity == 0, !layer.masksToBounds {
        layer.masksToBounds = true
        clipped.append(layer)
      }

      return
    }

    let within = layer.masksToBounds ? shown.intersection(layer.bounds) : shown

    for sublayer in sublayers {
      prepare(sublayer, showing: layer.convert(within, to: sublayer), hidden: &hidden, clipped: &clipped)
    }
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

  func applySheets(topX: CGFloat, hasDestination: Bool) {
    let size = bounds.size
    let metrics = HistorySwipePhysics.metrics(topX: topX, width: size.width, hasDestination: hasDestination)

    CATransaction.begin()
    CATransaction.setDisableActions(true)

    topSheetLayer.isHidden = false
    topSheetLayer.opacity = 1
    topSheetLayer.transform = CATransform3DMakeTranslation(metrics.topX, 0, 0)

    if hasDestination, underSnapshot != nil {
      underClipLayer.isHidden = false
      underClipLayer.frame = CGRect(x: 0, y: 0, width: metrics.underClipWidth, height: size.height)
      underImageLayer.transform = CATransform3DMakeTranslation(metrics.underX, 0, 0)
      underDimLayer.opacity = metrics.dimOpacity
    } else {
      underClipLayer.isHidden = true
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

      applySheets(topX: eval.position, hasDestination: state.hasDestination)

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
}
