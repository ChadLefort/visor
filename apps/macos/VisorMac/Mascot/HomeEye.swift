import AppKit
import SwiftUI
import VisorKit

struct HomeEye: View {
  let eye: MascotEye
  var perked = false
  var covered = false
  let size: CGFloat
  let lift: CGFloat
  @Environment(\.accessibilityReduceMotion) private var still
  @Environment(\.appearsActive) private var active
  @Environment(\.windowVisibility) private var window
  @State private var hopped = false

  var body: some View {
    Color.clear
      .frame(width: size, height: size)
      .contentShape(.circle)
      .overlay {
        DitherEyeHost(
          cells: Int(size / DitherEye.dot), inks: DitherInks(ThemeStore.shared.theme), typed: typed,
          playing: !still && active && !covered && window.visible
        )
        .allowsHitTesting(false)
      }
      .offset(y: hopped ? -DitherEye.dot * 2 : 0)
      .frame(height: size - lift, alignment: .bottom)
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

private struct DitherEyeHost: NSViewRepresentable {
  let cells: Int
  let inks: DitherInks
  let typed: CGPoint?
  let playing: Bool

  func makeNSView(context: Context) -> DitherEyeView { DitherEyeView() }

  func updateNSView(_ view: DitherEyeView, context: Context) {
    view.typed = typed
    view.show(cells: cells, inks: inks)
    view.playing = playing
  }
}

// oxlint-disable-next-line visor/comments -- AppKit lays the whole window out for each frame SwiftUI animates
/// Hands Core Animation one pixel a dot and lets it enlarge them, so a frame costs neither layout nor SwiftUI.
private final class DitherEyeView: NSView {
  var typed: CGPoint?
  var playing = false { didSet { if playing != oldValue { run() } } }
  private var shown: (cells: Int, inks: DitherInks)?
  private var drawing: DitherEye?
  private var gaze = EyeGaze()
  private var link: CADisplayLink?

  init() {
    super.init(frame: .zero)
    wantsLayer = true
    layerContentsRedrawPolicy = .never
    layer?.magnificationFilter = .nearest
    layer?.contentsGravity = .resize
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override var isFlipped: Bool { true }

  func show(cells: Int, inks: DitherInks) {
    guard cells > 0, shown?.cells != cells || shown?.inks != inks else { return }

    shown = (cells, inks)
    drawing = DitherEye(cells: cells, inks: inks)
    draw()
  }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()
    run()
  }

  private func run() {
    link?.invalidate()
    link = nil

    guard playing, window != nil else { return }

    let next = displayLink(target: self, selector: #selector(tick(_:)))

    next.preferredFrameRateRange = CAFrameRateRange(minimum: 24, maximum: 30, preferred: 30)
    next.add(to: .main, forMode: .common)
    link = next
  }

  @objc private func tick(_ link: CADisplayLink) {
    guard let window else { return }

    let pointer = convert(window.mouseLocationOutsideOfEventStream, from: nil)

    gaze.step(
      at: link.timestamp, pointer: CGPoint(x: pointer.x - bounds.midX, y: pointer.y - bounds.midY), typed: typed)
    draw()
  }

  private func draw() { layer?.contents = drawing?.image(gaze.look) }
}
