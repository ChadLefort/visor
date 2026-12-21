import AppKit
import QuartzCore

// oxlint-disable-next-line visor/comments -- a sliding column changes the viewport width on each frame or once at slide start
/// Holds transcript text rewrap while a sidebar or drawer slides or resizes, wrapping its rows once after motion
/// settles rather than on every frame of it.
final class TranscriptGlide {
  private static let quiet: CFTimeInterval = 0.12
  private static var slideUntil: CFTimeInterval = 0
  private var changed: CFTimeInterval = 0
  private var seen: CGFloat = 0
  private var settling: DispatchWorkItem?

  static func holdDuringSlide(for duration: Double = DeskMotion.drawerDuration + 0.04) {
    guard !DeskMotion.still else { return }

    slideUntil = max(slideUntil, CACurrentMediaTime() + duration)
  }

  func holds(_ width: CGFloat, after laid: CGFloat, settled: @escaping () -> Void) -> Bool {
    let now = CACurrentMediaTime()

    guard width != seen else { return settling != nil }

    let forced = laid > 0 && now < Self.slideUntil
    let sliding = forced || (laid > 0 && now - changed < Self.quiet)

    seen = width
    changed = now
    settling?.cancel()
    settling = nil

    guard sliding else { return false }

    let wait = forced ? max(Self.slideUntil - now, 0.02) : Self.quiet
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
