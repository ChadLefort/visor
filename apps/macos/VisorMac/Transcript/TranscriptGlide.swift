import AppKit
import QuartzCore

final class TranscriptGlide {
  enum Phase { case still, follows, slides }

  private static let quiet: CFTimeInterval = 0.12
  private let slideUntil: () -> CFTimeInterval
  private var changed: CFTimeInterval = 0
  private var seen: CGFloat = 0
  private var settling: DispatchWorkItem?
  private(set) var phase = Phase.still

  init(slideUntil: @escaping () -> CFTimeInterval) {
    self.slideUntil = slideUntil
  }

  func take(_ width: CGFloat, after laid: CGFloat, settled: @escaping () -> Void) {
    let now = CACurrentMediaTime()

    guard width != seen else { return }

    let until = slideUntil()
    let forced = laid > 0 && now < until

    if laid > 0, !forced, PaneDividerOverlay.shared.resizing {
      phase = .follows
    } else {
      phase = forced || (laid > 0 && now - changed < Self.quiet) ? .slides : .still
    }

    seen = width
    changed = now
    settling?.cancel()
    settling = nil

    guard phase != .still else { return }

    let wait = forced ? max(until - now, 0.02) : Self.quiet
    let settle = DispatchWorkItem { [weak self] in
      self?.changed = 0
      self?.settling = nil
      self?.phase = .still
      settled()
    }

    settling = settle
    DispatchQueue.main.asyncAfter(deadline: .now() + wait, execute: settle)
  }
}
