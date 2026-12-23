import QuartzCore
import SwiftUI
import VisorKit

#if os(macOS)
  typealias EyeNativeView = NSView
#else
  typealias EyeNativeView = UIView
#endif

// oxlint-disable-next-line visor/comments -- AppKit lays the whole window out for each frame SwiftUI animates
/// Hands Core Animation one pixel a dot and lets it enlarge them, so a frame costs neither layout nor SwiftUI.
class EyeLayer: EyeNativeView {
  var playing = false { didSet { if playing != oldValue { run() } } }
  private(set) var link: CADisplayLink?
  private var alarm: Timer?
  private var shown: (cells: Int, inks: DitherInks)?
  private var drawing: DitherEye?
  private var drawn: EyeLook?

  init() {
    super.init(frame: .zero)
    #if os(macOS)
      wantsLayer = true
      layerContentsRedrawPolicy = .never
    #else
      isUserInteractionEnabled = false
    #endif
    canvas?.magnificationFilter = .nearest
    canvas?.contentsGravity = .resize
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  var look: EyeLook { EyeLook() }

  func step(at time: TimeInterval) -> TimeInterval? { nil }

  func started() {}
  func stopped() {}

  final func show(cells: Int, inks: DitherInks) {
    guard cells > 0, shown?.cells != cells || shown?.inks != inks else { return }

    shown = (cells, inks)
    drawing = DitherEye(cells: cells, inks: inks)
    drawn = nil
    draw()
  }

  final func wake() {
    alarm?.invalidate()
    link?.isPaused = false
  }

  func draw() {
    guard drawn != look else { return }

    drawn = look
    canvas?.contents = drawing?.image(look)
  }

  private var canvas: CALayer? { layer }

  private func run() {
    link?.invalidate()
    link = nil
    alarm?.invalidate()
    stopped()

    guard playing, window != nil else { return draw() }

    let next = nextLink()

    next.preferredFrameRateRange = CAFrameRateRange(minimum: 24, maximum: 30, preferred: 30)
    next.add(to: .main, forMode: .common)
    link = next
    started()
  }

  @objc private func tick(_ link: CADisplayLink) {
    let now = link.timestamp
    let next = step(at: now)

    draw()

    guard let next else { return }

    let alarm = Timer(timeInterval: next - now, repeats: false) { [weak self] _ in
      MainActor.assumeIsolated { self?.wake() }
    }

    link.isPaused = true
    RunLoop.main.add(alarm, forMode: .common)
    self.alarm = alarm
  }

  #if os(macOS)
    override var isFlipped: Bool { true }

    override func viewDidMoveToWindow() {
      super.viewDidMoveToWindow()
      run()
    }

    private func nextLink() -> CADisplayLink { displayLink(target: self, selector: #selector(tick(_:))) }
  #else
    override func didMoveToWindow() {
      super.didMoveToWindow()
      run()
    }

    private func nextLink() -> CADisplayLink { CADisplayLink(target: self, selector: #selector(tick(_:))) }
  #endif
}
