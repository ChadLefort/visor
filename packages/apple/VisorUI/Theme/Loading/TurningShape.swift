import SwiftUI

#if os(macOS)
  import AppKit
#endif

enum TurnPace: Equatable {
  case steady(Double)
  case beat(Double)

  var period: Double {
    switch self {
    case .steady(let period), .beat(let period): period
    }
  }
}

struct TurningShape<Outline: Shape>: View {
  struct Pulse: Equatable {
    let opacity: Double
    let duration: Double
  }

  let outline: Outline
  var stroke: StrokeStyle?
  let tint: Color
  let turn: TurnPace
  var pulse: Pulse?
  var moves = true
  @Environment(\.accessibilityReduceMotion) private var still
  @Environment(\.windowVisibility) private var window

  private var moving: Bool { moves && window.visible }

  #if os(macOS)
    var body: some View {
      if moves {
        TurningLayer(outline: outline, stroke: stroke, tint: tint, motion: motion).allowsHitTesting(false)
      } else {
        drawn
      }
    }

    private var motion: TurningMotion {
      guard moving else { return .still }

      return still ? pulse.map { .pulsing($0.opacity, $0.duration) } ?? .still : .turning(turn)
    }
  #else
    var body: some View {
      let turning = moving && !still

      TimelineView(.animation(paused: !turning)) { context in
        drawn.rotationEffect(turning ? angle(at: context.date) : .zero)
      }
      .keyframeAnimator(initialValue: 1.0, repeating: moving && still && pulse != nil) { shape, shade in
        shape.opacity(shade)
      } keyframes: { _ in
        CubicKeyframe(pulse?.opacity ?? 1, duration: pulse?.duration ?? 1)
        CubicKeyframe(1, duration: pulse?.duration ?? 1)
      }
    }

    private func angle(at date: Date) -> Angle {
      let share = date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: turn.period) / turn.period

      return switch turn {
      case .steady: .degrees(360 * share)
      case .beat: .degrees(360 * UnitCurve.easeInOut.value(at: min(1, share * 2)))
      }
    }
  #endif

  @ViewBuilder private var drawn: some View {
    if let stroke { outline.stroke(tint, style: stroke) } else { outline.fill(tint) }
  }
}

#if os(macOS)
  private enum TurningMotion: Equatable {
    case still
    case turning(TurnPace)
    case pulsing(Double, Double)
  }

  // oxlint-disable-next-line visor/comments -- AppKit lays out the window for each frame SwiftUI animates, but Core Animation turns the shape in the render server for free
  private struct TurningLayer<Outline: Shape>: NSViewRepresentable {
    let outline: Outline
    let stroke: StrokeStyle?
    let tint: Color
    let motion: TurningMotion

    func makeNSView(context: Context) -> TurningLayerView { TurningLayerView() }

    func updateNSView(_ view: TurningLayerView, context: Context) {
      let color = tint.resolve(in: context.environment).cgColor

      view.outline = { outline.path(in: $0).cgPath }
      view.paint(stroke, color)
      view.motion = motion
    }
  }

  private final class TurningLayerView: ClickThroughView {
    var outline: (CGRect) -> CGPath = { CGPath(rect: $0, transform: nil) } { didSet { needsLayout = true } }
    var motion = TurningMotion.still { didSet { if motion != oldValue { play() } } }
    private let shape = CAShapeLayer()

    init() {
      super.init(frame: .zero)
      wantsLayer = true
      layer?.addSublayer(shape)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    func paint(_ stroke: StrokeStyle?, _ color: CGColor) {
      unanimated {
        shape.fillColor = stroke == nil ? color : nil
        shape.strokeColor = stroke == nil ? nil : color
        shape.lineWidth = stroke?.lineWidth ?? 0
        shape.lineCap = stroke?.lineCap == .round ? .round : .butt
      }
    }

    override func layout() {
      super.layout()

      // oxlint-disable-next-line visor/comments -- SwiftUI paths grow downward, an unflipped NSView's layer upward
      var upright = CGAffineTransform(scaleX: 1, y: -1).translatedBy(x: 0, y: -bounds.height)

      unanimated {
        shape.frame = bounds
        shape.path = outline(bounds).copy(using: &upright)
      }
    }

    override func viewDidMoveToWindow() {
      super.viewDidMoveToWindow()
      sharpen()
      play()
    }

    override func viewDidChangeBackingProperties() {
      super.viewDidChangeBackingProperties()
      sharpen()
    }

    private func sharpen() {
      guard let window else { return }

      unanimated { shape.contentsScale = window.backingScaleFactor }
    }

    // oxlint-disable-next-line visor/comments -- Core Animation drops a layer's animations once it leaves the window; begun on a whole cycle of its clock, every ring stands at the same angle
    private func play() {
      shape.removeAllAnimations()

      guard window != nil, let animation else { return }

      let cycle = animation.duration * (animation.autoreverses ? 2 : 1)
      let now = shape.convertTime(CACurrentMediaTime(), from: nil)

      animation.beginTime = (now / cycle).rounded(.down) * cycle
      animation.repeatCount = .infinity
      animation.isRemovedOnCompletion = false
      shape.add(animation, forKey: "motion")
    }

    private var animation: CAAnimation? {
      switch motion {
      case .still: return nil
      case .turning(let pace):
        let turn = CAKeyframeAnimation(keyPath: "transform.rotation.z")

        turn.duration = pace.period
        turn.values = [0, -2 * Double.pi]

        if case .beat = pace {
          turn.values = [0, -2 * Double.pi, -2 * Double.pi]
          turn.keyTimes = [0, 0.5, 1]
          turn.timingFunctions = [CAMediaTimingFunction(name: .easeInEaseOut), CAMediaTimingFunction(name: .linear)]
        }

        return turn
      case .pulsing(let opacity, let half):
        let pulse = CABasicAnimation(keyPath: "opacity")

        pulse.toValue = opacity
        pulse.duration = half
        pulse.autoreverses = true
        pulse.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)

        return pulse
      }
    }

    private func unanimated(_ change: () -> Void) {
      CATransaction.begin()
      CATransaction.setDisableActions(true)
      change()
      CATransaction.commit()
    }
  }
#endif
