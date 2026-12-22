import AppKit
import QuartzCore
import SwiftUI

struct PictureZoomCanvas: NSViewRepresentable {
  struct StateSpec {
    let image: NSImage?
    let frame: CGRect
    let cornerRadius: CGFloat
    let imageOpacity: CGFloat
    let showsBorder: Bool
    let borderColor: NSColor
    let zoom: CGFloat
    let canSwipeBack: Bool
    let canSwipeForward: Bool
    let phase: PictureLightbox.Phase
    let animateRevision: Int
    let reduceMotion: Bool
  }

  struct Callbacks {
    let onBackdropClick: () -> Void
    let onBackdropDoubleClick: () -> Void
    let onDoubleClick: (CGPoint) -> Void
    let onPinch: (CGFloat, CGPoint) -> Void
    let onPan: (CGSize) -> Void
    let onSwipeOffset: (CGFloat) -> Void
    let onSwipeStep: (Int) -> Void
    let onPointerMove: () -> Void
  }

  let spec: StateSpec
  let callbacks: Callbacks

  func makeNSView(context: Context) -> PictureCanvasView {
    PictureCanvasView(callbacks: callbacks)
  }

  func updateNSView(_ view: PictureCanvasView, context: Context) {
    view.callbacks = callbacks
    view.apply(spec)
  }
}

final class PictureCanvasView: NSView {
  private static let swipeCommit: CGFloat = 0.45
  private static let swipeTravel: CGFloat = 140

  var callbacks: PictureZoomCanvas.Callbacks
  private let imageView = NSImageView()
  private var trackingArea: NSTrackingArea?
  private weak var previousResponder: NSResponder?
  private var previousSelection: NSRange?
  private var hasApplied = false
  private var lastPhase: PictureLightbox.Phase = .opening
  private var lastAnimateRevision = 0
  private var zoom: CGFloat = 1
  private var canSwipeBack = false
  private var canSwipeForward = false
  private var dragging = false
  private var lastDragPoint = CGPoint.zero
  private var decidingSwipe = false
  private var trackingSwipe = false
  private var swipeArmed = false
  private var pendingBackdropClick: Task<Void, Never>?

  init(callbacks: PictureZoomCanvas.Callbacks) {
    self.callbacks = callbacks
    super.init(frame: .zero)
    wantsLayer = true
    imageView.wantsLayer = true
    imageView.imageFrameStyle = .none
    imageView.imageScaling = .scaleProportionallyUpOrDown
    imageView.animates = true
    imageView.imageAlignment = .alignCenter
    imageView.layer?.masksToBounds = true
    imageView.layer?.minificationFilter = .trilinear
    imageView.layer?.magnificationFilter = .linear
    addSubview(imageView)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override var isFlipped: Bool { true }

  override var acceptsFirstResponder: Bool { true }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    guard let window else { return }

    let holder = window.firstResponder

    previousResponder = Self.owner(of: holder)
    previousSelection = (holder as? NSTextView)?.selectedRange()
    window.makeFirstResponder(self)
  }

  override func viewWillMove(toWindow newWindow: NSWindow?) {
    super.viewWillMove(toWindow: newWindow)

    guard newWindow == nil, let window else { return }

    if let previous = previousResponder as? NSView, previous.window === window,
      window.firstResponder === self || window.firstResponder === window,
      window.makeFirstResponder(previous)
    {
      // oxlint-disable-next-line visor/comments -- AppKit selects a text field's whole text when it takes focus
      if let previousSelection, let editor = window.firstResponder as? NSTextView {
        editor.setSelectedRange(previousSelection)
      }
    }
  }

  override func updateTrackingAreas() {
    super.updateTrackingAreas()

    if let trackingArea { removeTrackingArea(trackingArea) }

    let area = NSTrackingArea(
      rect: bounds, options: [.mouseMoved, .activeAlways, .inVisibleRect], owner: self, userInfo: nil)

    addTrackingArea(area)
    trackingArea = area
  }

  func apply(_ spec: PictureZoomCanvas.StateSpec) {
    zoom = spec.zoom
    canSwipeBack = spec.canSwipeBack
    canSwipeForward = spec.canSwipeForward

    if imageView.image !== spec.image { imageView.image = spec.image }

    let borderWidth: CGFloat = spec.showsBorder ? 1 : 0
    let shouldAnimate =
      hasApplied && (spec.phase != lastPhase || spec.animateRevision != lastAnimateRevision)

    hasApplied = true
    lastPhase = spec.phase
    lastAnimateRevision = spec.animateRevision

    if shouldAnimate {
      let duration = spec.phase == .closing ? DeskMotion.base : DeskMotion.panelDuration

      NSAnimationContext.runAnimationGroup { context in
        context.duration = spec.reduceMotion ? DeskMotion.fast : duration
        context.timingFunction = CAMediaTimingFunction(controlPoints: 0.2, 0, 0, 1)
        context.allowsImplicitAnimation = true

        if spec.reduceMotion {
          imageView.frame = spec.frame
        } else {
          imageView.animator().frame = spec.frame
        }

        imageView.animator().alphaValue = spec.imageOpacity
        imageView.layer?.masksToBounds = true
        imageView.layer?.cornerRadius = spec.cornerRadius
        imageView.layer?.borderWidth = borderWidth
        imageView.layer?.borderColor = spec.borderColor.cgColor
      }
    } else {
      CATransaction.begin()
      CATransaction.setDisableActions(true)
      imageView.frame = spec.frame
      imageView.alphaValue = spec.imageOpacity
      imageView.layer?.masksToBounds = true
      imageView.layer?.cornerRadius = spec.cornerRadius
      imageView.layer?.borderWidth = borderWidth
      imageView.layer?.borderColor = spec.borderColor.cgColor
      CATransaction.commit()
    }
  }

  override func mouseMoved(with event: NSEvent) {
    callbacks.onPointerMove()
    updateCursor(at: convert(event.locationInWindow, from: nil))
  }

  override func mouseDown(with event: NSEvent) {
    let point = convert(event.locationInWindow, from: nil)
    let inside = imageView.frame.contains(point)

    if event.clickCount == 2, inside {
      dragging = false
      callbacks.onDoubleClick(point)
      return
    }

    if !inside, zoom <= 1.01 {
      clickBackdrop(event.clickCount)
      return
    }

    if inside, zoom > 1.01 {
      dragging = true
      lastDragPoint = point
      NSCursor.closedHand.set()
    }
  }

  override func mouseDragged(with event: NSEvent) {
    guard dragging, zoom > 1.01 else { return }

    let point = convert(event.locationInWindow, from: nil)
    let delta = CGSize(width: point.x - lastDragPoint.x, height: point.y - lastDragPoint.y)

    lastDragPoint = point
    callbacks.onPan(delta)
  }

  override func mouseUp(with event: NSEvent) {
    if dragging {
      dragging = false
      updateCursor(at: convert(event.locationInWindow, from: nil))
    }
  }

  override func magnify(with event: NSEvent) {
    let scale = max(0.25, 1 + event.magnification)
    let anchor = convert(event.locationInWindow, from: nil)

    callbacks.onPinch(scale, anchor)
  }

  override func scrollWheel(with event: NSEvent) {
    if zoom > 1.01 {
      let scale: CGFloat = event.hasPreciseScrollingDeltas ? 1 : 8

      callbacks.onPan(CGSize(width: event.scrollingDeltaX * scale, height: event.scrollingDeltaY * scale))
      return
    }

    guard canSwipeBack || canSwipeForward else { return }

    if event.phase == .began { decidingSwipe = true }

    guard decidingSwipe, !trackingSwipe, event.phase == .began || event.phase == .changed else { return }

    let across = event.scrollingDeltaX

    guard across != 0 || event.scrollingDeltaY != 0 else { return }

    decidingSwipe = false

    guard abs(across) > abs(event.scrollingDeltaY), NSEvent.isSwipeTrackingFromScrollEventsEnabled else { return }

    trackSwipe(event)
  }

  override func swipe(with event: NSEvent) {
    guard zoom <= 1.01 else { return }

    if event.deltaX > 0, canSwipeBack {
      callbacks.onSwipeStep(-1)
    } else if event.deltaX < 0, canSwipeForward {
      callbacks.onSwipeStep(1)
    }
  }

  // oxlint-disable-next-line visor/comments -- AppKit reports the first click of a double-click on its own first
  private func clickBackdrop(_ count: Int) {
    pendingBackdropClick?.cancel()

    if count == 2 {
      callbacks.onBackdropDoubleClick()
      return
    }

    guard count == 1 else { return }

    pendingBackdropClick = Task { [weak self] in
      try? await Task.sleep(for: .seconds(NSEvent.doubleClickInterval))

      guard !Task.isCancelled else { return }

      self?.callbacks.onBackdropClick()
    }
  }

  private func trackSwipe(_ event: NSEvent) {
    trackingSwipe = true
    event.trackSwipeEvent(
      options: [.lockDirection, .clampGestureAmount],
      dampenAmountThresholdMin: canSwipeForward ? -1 : 0,
      max: canSwipeBack ? 1 : 0
    ) { [weak self] amount, phase, done, _ in
      MainActor.assumeIsolated { self?.followSwipe(amount, phase: phase, done: done) }
    }
  }

  private func followSwipe(_ amount: CGFloat, phase: NSEvent.Phase, done: Bool) {
    callbacks.onSwipeOffset(done ? 0 : amount * Self.swipeTravel)

    let past = !done && abs(amount) >= Self.swipeCommit

    if past != swipeArmed {
      swipeArmed = past

      if past { Haptics.levelChange() }
    }

    if phase == .ended, amount != 0 {
      callbacks.onSwipeStep(amount > 0 ? -1 : 1)
    }

    if done {
      trackingSwipe = false
      swipeArmed = false
    }
  }

  private func updateCursor(at point: CGPoint) {
    if dragging {
      NSCursor.closedHand.set()
    } else if zoom > 1.01, imageView.frame.contains(point) {
      NSCursor.openHand.set()
    } else {
      NSCursor.arrow.set()
    }
  }

  // oxlint-disable-next-line visor/comments -- AppKit's shared field editor leaves the window once focus moves on
  private static func owner(of responder: NSResponder?) -> NSResponder? {
    guard let editor = responder as? NSTextView, editor.isFieldEditor else { return responder }

    return editor.delegate as? NSResponder ?? responder
  }
}
