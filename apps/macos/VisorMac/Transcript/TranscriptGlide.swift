import AppKit
import QuartzCore

final class TranscriptGlide {
  private static let quiet: CFTimeInterval = 0.12
  private static let riseKey = "rise"
  private static var fade: CATransition {
    let fade = CATransition()

    fade.duration = 0.14

    return fade
  }

  private let slideUntil: () -> CFTimeInterval
  private var changed: CFTimeInterval = 0
  private var seen: CGFloat = 0
  private var settling: DispatchWorkItem?
  private(set) var sliding = false

  init(slideUntil: @escaping () -> CFTimeInterval) {
    self.slideUntil = slideUntil
  }

  func rise(_ list: NSScrollView, by distance: CGFloat, in height: CGFloat, edge: TranscriptEdgeFade, follows: Bool) {
    guard !DeskMotion.still else { return }

    edge.slideBottom(by: distance)

    guard follows, let page = list.contentView.layer else { return }

    let past = height - list.contentView.bounds.height
    let moved = max(past, 0) - max(past - distance, 0)
    let from = page.drawn(during: Self.riseKey).sublayerTransform.m42 + moved

    page.slide("sublayerTransform.translation.y", from: from, to: CGFloat.zero, key: Self.riseKey)
  }

  func take(_ width: CGFloat, after laid: CGFloat, in list: NSView, settled: @escaping () -> Void) {
    let now = CACurrentMediaTime()

    guard width != seen else { return }

    let until = slideUntil()
    let forced = laid > 0 && now < until

    sliding = laid > 0 && (forced || now - changed < Self.quiet || PaneDividerOverlay.shared.resizing)

    seen = width
    changed = now
    settling?.cancel()
    settling = nil

    guard sliding else { return }

    let wait = forced ? max(until - now, 0.02) : Self.quiet
    let settle = DispatchWorkItem { [weak self, weak list] in
      self?.changed = 0
      self?.settling = nil
      self?.sliding = false
      list?.layer?.add(Self.fade, forKey: "settle")
      settled()
    }

    settling = settle
    DispatchQueue.main.asyncAfter(deadline: .now() + wait, execute: settle)
  }
}
