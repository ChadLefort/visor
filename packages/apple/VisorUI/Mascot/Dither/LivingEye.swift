import SwiftUI
import VisorKit

struct LivingEye: View {
  let eye: MascotEye
  let perked: Bool
  let playing: Bool
  let size: CGFloat
  @Environment(\.accessibilityReduceMotion) private var still
  @Environment(\.ditherTheme) private var theme
  @State private var hopped = false

  var body: some View {
    Color.clear
      .frame(width: size, height: size)
      .contentShape(.circle)
      .overlay {
        LivingEyeHost(
          cells: Int(size / DitherEye.dot), inks: DitherInks(theme ?? ThemeStore.shared.theme), typed: typed,
          playing: playing && !still
        )
        .allowsHitTesting(false)
        .offset(y: hopped ? -DitherEye.dot * 2 : 0)
      }
      .onChange(of: perked) { _, perked in
        if perked { Task { await perkUp() } }
      }
      .accessibilityHidden(true)
  }

  private var typed: CGPoint? {
    let reach = CGFloat(MascotLook.reach)

    return eye.look == .zero ? nil : CGPoint(x: eye.look.x / reach, y: eye.look.y / reach)
  }

  private func perkUp() async {
    guard !still else { return }

    withAnimation(.spring(response: 0.28, dampingFraction: 0.45)) { hopped = true }
    eye.look(0, -CGFloat(MascotLook.reach))
    try? await Task.sleep(for: .milliseconds(420))
    withAnimation(.spring(response: 0.4, dampingFraction: 0.7)) { hopped = false }
    try? await Task.sleep(for: .milliseconds(800))
    eye.look(0, 0)
  }
}

private struct LivingEyeHost {
  let cells: Int
  let inks: DitherInks
  let typed: CGPoint?
  let playing: Bool

  private func update(_ view: LivingEyeLayer) {
    view.typed = typed
    view.show(cells: cells, inks: inks)
    view.playing = playing
  }
}

#if os(macOS)
  extension LivingEyeHost: NSViewRepresentable {
    func makeNSView(context: Context) -> LivingEyeLayer { LivingEyeLayer() }
    func updateNSView(_ view: LivingEyeLayer, context: Context) { update(view) }
  }
#else
  extension LivingEyeHost: UIViewRepresentable {
    func makeUIView(context: Context) -> LivingEyeLayer { LivingEyeLayer() }
    func updateUIView(_ view: LivingEyeLayer, context: Context) { update(view) }
  }
#endif

private final class LivingEyeLayer: EyeLayer {
  var typed: CGPoint? { didSet { if typed != oldValue { wake() } } }
  private var gaze = EyeGaze()
  private var pointer: EyePointer?

  override var look: EyeLook { gaze.look }

  override func started() { pointer = EyePointer(for: self) { [weak self] in self?.wake() } }

  override func stopped() {
    pointer?.stop()
    pointer = nil
    gaze.openLid()
  }

  override func step(at time: TimeInterval) -> TimeInterval? {
    let point = pointer?.point.map { point in
      let here = convert(point, from: nil)

      return CGPoint(x: here.x - bounds.midX, y: here.y - bounds.midY)
    }

    gaze.step(at: time, pointer: point, typed: typed)

    return gaze.nextMove(after: time)
  }
}
