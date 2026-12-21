import AppKit
import Observation
import QuartzCore
import SwiftUI

// oxlint-disable-next-line visor/comments -- SwiftUI can't animate an NSSplitView column's width
/// How far a side panel is open, from 0 to 1, stepped on every display frame so the panel's edge and the column
/// beside it move together. A new target starts from wherever the panel is.
@Observable
final class DrawerSlide {
  private(set) var shown: Double
  private(set) var isClosed: Bool
  private(set) var isMoving = false
  @ObservationIgnored private var target: Double
  @ObservationIgnored private var from = 0.0
  @ObservationIgnored private var start: CFTimeInterval = 0
  @ObservationIgnored private var link: CADisplayLink?

  init(open: Bool) {
    let value: Double = open ? 1 : 0

    shown = value
    target = value
    isClosed = !open
  }

  func move(open: Bool, still: Bool = DeskMotion.still) {
    let next: Double = open ? 1 : 0

    guard next != target || (still && shown != next) else { return }

    target = next

    guard !still else { return settle(at: next) }

    from = shown
    start = CACurrentMediaTime()

    if link == nil {
      let screen = (NSApp.mainWindow ?? NSApp.windows.first { $0.isVisible })?.screen ?? NSScreen.main
      let ticks = screen?.displayLink(target: SlideTick(self), selector: #selector(SlideTick.fire))

      ticks?.add(to: .main, forMode: .common)
      link = ticks
    }

    show(shown)
  }

  fileprivate func step(at time: CFTimeInterval) {
    let progress = min(max((time - start) / DeskMotion.drawerDuration, 0), 1)

    if progress >= 1 { return settle(at: target) }

    show(from + (target - from) * DeskMotion.drawerCurve.value(at: progress))
  }

  private func settle(at value: Double) {
    link?.invalidate()
    link = nil
    target = value
    show(value)
  }

  private func show(_ value: Double) {
    let moving = link != nil && value != target

    if shown != value { shown = value }
    if isClosed != (value == 0) { isClosed = value == 0 }
    if isMoving != moving { isMoving = moving }
  }
}

private final class SlideTick: NSObject {
  private weak var slide: DrawerSlide?

  init(_ slide: DrawerSlide) { self.slide = slide }

  @objc func fire(_ link: CADisplayLink) {
    guard let slide else { return link.invalidate() }

    slide.step(at: link.targetTimestamp)
  }
}
