import AppKit
import QuartzCore
import SwiftUI
import VisorKit

final class PaneWindow: NSWindow {
  let pane: PaneID
  private(set) var traveling = false
  private(set) var manualDragging = false
  private var leaving: [CheckedContinuation<Void, Never>] = []
  private var travel: Travel?
  private var link: CADisplayLink?
  private var titleDrag: TitleDrag?

  private struct Travel {
    let from: CGPoint
    let to: CGPoint
    var started: CFTimeInterval?
  }

  private struct TitleDrag {
    let startScreen: CGPoint
    let startOrigin: CGPoint
    var moved = false
  }

  init(pane: PaneID, page: NSView, level: NSWindow.Level) {
    self.pane = pane
    super.init(
      contentRect: .zero, styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
      backing: .buffered, defer: false)
    self.level = level
    isReleasedWhenClosed = false
    titlebarAppearsTransparent = true
    titleVisibility = .hidden
    toolbarStyle = .unified
    isOpaque = false
    backgroundColor = .clear
    collectionBehavior = [.fullScreenPrimary]
    tabbingMode = .disallowed
    animationBehavior = .none
    contentMinSize = PaneLimits.shared.leastFloating
    contentView = page
  }

  func leaveFullScreen() async {
    guard styleMask.contains(.fullScreen) else { return }

    await withCheckedContinuation { left in
      leaving.append(left)

      if leaving.count == 1 { toggleFullScreen(nil) }
    }
  }

  // oxlint-disable-next-line visor/comments -- AppKit ignores toggleFullScreen while a window is still going full screen
  /// A window asked to leave while it was still going full screen is asked again once it has.
  func enteredFullScreen() {
    if !leaving.isEmpty { toggleFullScreen(nil) }
  }

  func leftFullScreen() {
    let waiting = leaving

    leaving = []

    for left in waiting { left.resume() }
  }

  func travel(to destination: CGPoint) {
    arrive()
    traveling = true
    travel = Travel(from: frame.origin, to: destination, started: nil)
    link = displayLink(target: self, selector: #selector(step))
    link?.add(to: .main, forMode: .common)
  }

  @objc private func step(_ displayLink: CADisplayLink) {
    guard var travel else { return }

    let start = travel.started ?? displayLink.timestamp

    if travel.started == nil {
      travel.started = start
      self.travel = travel
    }

    let elapsed = max(0, displayLink.timestamp - start)
    let part = min(elapsed / DeskMotion.panelDuration, 1)
    let eased = DeskMotion.panelCurve.value(at: part)
    let next = CGPoint(
      x: (travel.from.x + (travel.to.x - travel.from.x) * eased).rounded(),
      y: (travel.from.y + (travel.to.y - travel.from.y) * eased).rounded())

    if frame.origin != next { setFrameOrigin(next) }

    let alpha = min(CGFloat(elapsed / DeskMotion.fast), 1)

    if abs(alphaValue - alpha) > 0.005 { alphaValue = alpha }

    if part >= 1 { arrive() }
  }

  private func arrive() {
    link?.invalidate()
    link = nil

    let destination = travel?.to

    travel = nil
    traveling = false

    if alphaValue != 1 { alphaValue = 1 }

    if let destination, frame.origin != destination { setFrameOrigin(destination) }
  }

  func beginTitleDrag(with event: NSEvent) {
    guard !traveling, !styleMask.contains(.fullScreen) else { return }

    titleDrag = TitleDrag(startScreen: Self.screenPoint(of: event, in: self), startOrigin: frame.origin)
  }

  func clearTitleDrag() {
    titleDrag = nil
    manualDragging = false
  }

  override func sendEvent(_ event: NSEvent) {
    switch event.type {
    case .leftMouseDown:
      if canDragTitlebar(at: event) {
        beginTitleDrag(with: event)
      } else {
        titleDrag = nil
      }

      super.sendEvent(event)
    case .leftMouseDragged:
      if var drag = titleDrag {
        let point = Self.screenPoint(of: event, in: self)
        let dx = point.x - drag.startScreen.x
        let dy = point.y - drag.startScreen.y

        if !drag.moved, hypot(dx, dy) >= 3 { drag.moved = true }

        titleDrag = drag

        if drag.moved {
          manualDragging = true
          setFrameOrigin(CGPoint(x: (drag.startOrigin.x + dx).rounded(), y: (drag.startOrigin.y + dy).rounded()))
          PaneWindows.shared.dragMoved(self, at: point, manual: true)

          return
        }
      }

      super.sendEvent(event)
    case .leftMouseUp:
      if let drag = titleDrag {
        titleDrag = nil

        if drag.moved {
          manualDragging = false
          PaneWindows.shared.endManualDrag(self)

          return
        }
      }

      manualDragging = false
      super.sendEvent(event)
    default:
      super.sendEvent(event)
    }
  }

  override func close() {
    titleDrag = nil
    manualDragging = false
    arrive()
    super.close()
    leftFullScreen()
  }

  private func canDragTitlebar(at event: NSEvent) -> Bool {
    guard !traveling, !styleMask.contains(.fullScreen) else { return false }

    let bar = max(frame.height - contentLayoutRect.maxY, 52)

    guard event.locationInWindow.y >= frame.height - bar else { return false }

    guard let hit = contentView?.superview?.hitTest(event.locationInWindow) else { return true }

    var view: NSView? = hit

    while let current = view {
      if current is WindowTitleDragView { return true }

      if current is NSControl || current is NSText { return false }

      if current === contentView { return true }

      view = current.superview
    }

    view = hit

    while let current = view {
      if NSStringFromClass(type(of: current)).contains("NSHostingView") { return false }

      view = current.superview
    }

    return true
  }

  private static func screenPoint(of event: NSEvent, in window: NSWindow) -> CGPoint {
    if let cg = event.cgEvent?.location, let primary = NSScreen.screens.first {
      return CGPoint(x: cg.x, y: primary.frame.height - cg.y)
    }

    return window.convertPoint(toScreen: event.locationInWindow)
  }
}
