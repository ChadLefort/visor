import SwiftUI
import VisorKit

struct TalkEye: View {
  let phase: MascotModel.Phase
  let levels: [Float]
  let size: CGFloat
  @Environment(\.accessibilityReduceMotion) private var still
  @Environment(\.windowVisibility) private var window

  var body: some View {
    let recent = levels.suffix(4)

    TalkEyeHost(
      look: TalkEyeLook(size: size), inks: DitherInks(ThemeStore.shared.theme), phase: phase.gaze,
      level: Double(recent.reduce(0, +)) / Double(max(1, recent.count)), playing: !still && window.visible
    )
    .frame(width: size, height: size)
    .background { Circle().fill(Palette.bg).padding(1) }
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }
}

private struct TalkEyeLook: Equatable {
  let cells: Int
  let dots: Int
  let dot: CGFloat
  let radius: Double
  let reach: Double

  init(size: CGFloat) {
    let large = size >= 96

    cells = Int(size / (large ? DitherEye.dot : 1))
    dot = large ? DotPatch.dot : 2
    reach = large ? 2.4 : 1.5
    radius = Double(size / 2 / dot)
    dots = Int((radius * reach * 2).rounded(.up))
  }
}

extension MascotModel.Phase {
  fileprivate var gaze: TalkGaze.Phase {
    switch self {
    case .starting, .ready, .resting: .calm
    case .listening: .listening
    case .thinking: .thinking
    case .speaking: .speaking
    case .failed, .microphoneOff: .still
    }
  }
}

private struct TalkEyeHost {
  let look: TalkEyeLook
  let inks: DitherInks
  let phase: TalkGaze.Phase
  let level: Double
  let playing: Bool

  private func update(_ view: TalkEyeLayer) {
    view.surround(look, ink: inks.accent)
    view.show(cells: look.cells, inks: inks)
    view.level = level
    view.phase = phase
    view.playing = playing
  }
}

#if os(macOS)
  extension TalkEyeHost: NSViewRepresentable {
    func makeNSView(context: Context) -> TalkEyeLayer { TalkEyeLayer() }
    func updateNSView(_ view: TalkEyeLayer, context: Context) { update(view) }
  }
#else
  extension TalkEyeHost: UIViewRepresentable {
    func makeUIView(context: Context) -> TalkEyeLayer { TalkEyeLayer() }
    func updateUIView(_ view: TalkEyeLayer, context: Context) { update(view) }
  }
#endif

private final class TalkEyeLayer: EyeLayer {
  var level = 0.0
  var phase = TalkGaze.Phase.calm { didSet { if phase != oldValue { turn() } } }
  private let halo = CALayer()
  private var gaze = TalkGaze()
  private var around: (look: TalkEyeLook, ink: SIMD3<Double>, field: TalkDots)?
  private var pixels: [UInt32] = []
  private var lit: Double?

  override init() {
    super.init()
    halo.magnificationFilter = .nearest
    halo.contentsGravity = .resize
    halo.actions = ["contents": NSNull(), "bounds": NSNull(), "position": NSNull()]

    let layer: CALayer? = layer

    layer?.addSublayer(halo)
  }

  override var look: EyeLook { gaze.look }

  func surround(_ look: TalkEyeLook, ink: SIMD3<Double>) {
    guard around?.look != look || around?.ink != ink else { return }

    let side = CGFloat(look.dots) * look.dot
    let middle = CGFloat(look.radius) * look.dot

    around = (look, ink, TalkDots(cells: look.dots, radius: look.radius, reach: look.reach))
    pixels = [UInt32](repeating: 0, count: look.dots * look.dots)
    lit = nil
    halo.bounds = CGRect(x: 0, y: 0, width: side, height: side)
    halo.position = CGPoint(x: middle, y: middle)
  }

  override func stopped() { gaze.rest(phase) }

  override func step(at time: TimeInterval) -> TimeInterval? {
    gaze.step(at: time, phase: phase, level: level)

    return gaze.nextMove(after: time)
  }

  override func draw() {
    super.draw()

    guard let around, lit != gaze.glow else { return }

    lit = gaze.glow

    for dot in around.field.dots { pixels[dot.index] = DitherInks.dot(around.ink, strength: dot.light(gaze.glow)) }

    halo.contents = Dither.image(pixels, width: around.look.dots, height: around.look.dots)
  }

  private func turn() {
    guard link == nil else { return wake() }

    gaze.rest(phase)
    draw()
  }
}
