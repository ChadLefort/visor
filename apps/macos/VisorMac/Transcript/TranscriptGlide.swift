import AppKit
import QuartzCore

final class TranscriptGlide {
  private static let quiet: CFTimeInterval = 0.12
  private let slideUntil: () -> CFTimeInterval
  private var changed: CFTimeInterval = 0
  private var seen: CGFloat = 0
  private var settling: DispatchWorkItem?

  init(slideUntil: @escaping () -> CFTimeInterval = { 0 }) {
    self.slideUntil = slideUntil
  }

  func holds(_ width: CGFloat, after laid: CGFloat, settled: @escaping () -> Void) -> Bool {
    let now = CACurrentMediaTime()

    guard width != seen else { return settling != nil }

    let until = slideUntil()
    let forced = laid > 0 && now < until
    let rapid = !PaneDividerOverlay.shared.resizing && now - changed < Self.quiet
    let sliding = forced || (laid > 0 && rapid)

    seen = width
    changed = now
    settling?.cancel()
    settling = nil

    guard sliding else { return false }

    let wait = forced ? max(until - now, 0.02) : Self.quiet
    let settle = DispatchWorkItem { [weak self] in
      self?.changed = 0
      self?.settling = nil
      settled()
    }

    settling = settle
    DispatchQueue.main.asyncAfter(deadline: .now() + wait, execute: settle)

    return true
  }
}
