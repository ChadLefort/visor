import AppKit
import QuartzCore
import SwiftUI
import VisorKit

final class PaneWindow: NSWindow {
  let pane: PaneID
  private(set) var traveling = false
  var afterFullScreen: (() -> Void)?
  private var travel: Travel?
  private var link: CADisplayLink?

  private struct Travel {
    let from: CGRect
    let to: CGRect
    let started: CFTimeInterval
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

  func travel(to frame: CGRect, animated: Bool) {
    arrive()

    guard animated, frame != self.frame else { return setFrame(frame, display: true) }

    traveling = true
    travel = Travel(from: self.frame, to: frame, started: CACurrentMediaTime())
    link = displayLink(target: self, selector: #selector(step))
    link?.add(to: .main, forMode: .common)
  }

  @objc private func step() {
    guard let travel else { return }

    let part = min((CACurrentMediaTime() - travel.started) / DeskMotion.panelDuration, 1)
    let eased = DeskMotion.panelCurve.value(at: part)
    let (from, to) = (travel.from, travel.to)

    setFrame(
      CGRect(
        x: from.minX + (to.minX - from.minX) * eased, y: from.minY + (to.minY - from.minY) * eased,
        width: from.width + (to.width - from.width) * eased, height: from.height + (to.height - from.height) * eased),
      display: true)

    if part >= 1 { arrive() }
  }

  private func arrive() {
    link?.invalidate()
    link = nil
    travel = nil
    traveling = false
  }

  override func close() {
    arrive()
    super.close()
  }
}
