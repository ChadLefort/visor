import AppKit
import SwiftUI

struct LayerMotion: Equatable {
  struct Look: Equatable {
    var scale = CGSize(width: 1, height: 1)
    var rise: CGFloat = 0
    var opacity = 1.0
  }

  let period: TimeInterval
  let looks: [Look]
  var stepped = false
}

extension View {
  // oxlint-disable-next-line visor/comments -- AppKit lays the whole window out for each frame SwiftUI animates
  /// Core Animation plays the motion in the render server, which costs the app nothing per frame. The view sits in
  /// the middle of `room`, shows the first look until it plays, holds the look it reached when `playing` stops, and
  /// takes no clicks.
  func layerMotion(_ motion: LayerMotion, playing: Bool, room: CGSize) -> some View {
    LayerMotionHost(motion: motion, playing: playing, content: frame(width: room.width, height: room.height))
      .frame(width: room.width, height: room.height)
      .allowsHitTesting(false)
  }
}

private struct LayerMotionHost<Content: View>: NSViewRepresentable {
  let motion: LayerMotion
  let playing: Bool
  let content: Content

  func makeNSView(context: Context) -> LayerMotionView<Content> { LayerMotionView(content) }

  func updateNSView(_ view: LayerMotionView<Content>, context: Context) {
    view.hosting.rootView = content
    view.play(motion, playing: playing)
  }
}

private final class LayerMotionView<Content: View>: NSView {
  let hosting: NSHostingView<Content>
  private var motion: LayerMotion?
  private var playing = false
  private var laid = CGSize.zero

  private static var key: String { "motion" }
  // oxlint-disable-next-line visor/comments -- Core Animation reads a begin time of zero as now
  // The layer's clock and every motion start here, so a motion that replaces another carries on from its place.
  private static var start: CFTimeInterval { 1 }

  init(_ content: Content) {
    hosting = NSHostingView(rootView: content)
    super.init(frame: .zero)
    hosting.sizingOptions = []
    hosting.autoresizingMask = [.width, .height]
    hosting.wantsLayer = true
    hosting.layer?.speed = 0
    hosting.layer?.timeOffset = Self.start
    addSubview(hosting)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override var isFlipped: Bool { true }

  override func layout() {
    super.layout()
    install()
  }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()
    install()
  }

  func play(_ next: LayerMotion, playing now: Bool) {
    if next != motion {
      motion = next
      laid = .zero
    }

    install()

    guard now != playing, let layer = hosting.layer else { return }

    playing = now

    if now {
      let reached = layer.timeOffset

      layer.speed = 1
      layer.timeOffset = 0
      layer.beginTime = 0
      layer.beginTime = layer.convertTime(CACurrentMediaTime(), from: nil) - reached
    } else {
      layer.timeOffset = layer.convertTime(CACurrentMediaTime(), from: nil)
      layer.speed = 0
    }
  }

  private func install() {
    guard let motion, let layer = hosting.layer, bounds.size != .zero else { return }
    guard laid != bounds.size || layer.animation(forKey: Self.key) == nil else { return }

    laid = bounds.size

    // oxlint-disable-next-line visor/comments -- AppKit anchors a view's layer at a corner
    // A look scales about the middle, which the transform has to carry from the layer's anchor.
    let middle = CGPoint(
      x: (0.5 - layer.anchorPoint.x) * bounds.width, y: (0.5 - layer.anchorPoint.y) * bounds.height)
    let looks = motion.stepped ? motion.looks : motion.looks + motion.looks.prefix(1)
    let transform = CAKeyframeAnimation(keyPath: "transform")
    let opacity = CAKeyframeAnimation(keyPath: "opacity")
    let both = CAAnimationGroup()

    transform.values = looks.map { look in
      let moved = CATransform3DMakeTranslation(middle.x, middle.y - look.rise, 0)
      let scaled = CATransform3DScale(moved, look.scale.width, look.scale.height, 1)

      return NSValue(caTransform3D: CATransform3DTranslate(scaled, -middle.x, -middle.y, 0))
    }
    opacity.values = looks.map(\.opacity)

    for animation in [transform, opacity] {
      animation.duration = motion.period
      animation.calculationMode = motion.stepped ? .discrete : .linear
    }

    both.animations = [transform, opacity]
    both.duration = motion.period
    both.repeatCount = .infinity
    both.beginTime = Self.start
    layer.add(both, forKey: Self.key)
  }
}
