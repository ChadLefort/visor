import AppKit
import QuartzCore
import SwiftUI

// oxlint-disable-next-line visor/comments -- SwiftUI's offset steps AppKit scroll and table hosts on the main thread every frame, so Core Animation slides this on the render server
struct LayerSlide<Content: View>: NSViewRepresentable {
  let width: CGFloat
  let offsetX: CGFloat
  let opacity: Double
  let animated: Bool
  let interactive: Bool
  let syncContent: Bool
  var onSettled: ((Bool) -> Void)?
  @ViewBuilder let content: () -> Content

  func makeNSView(context: Context) -> LayerSlideContainer<Content> {
    LayerSlideContainer(
      rootView: HostedRoot(content: content(), environment: context.environment),
      environment: context.environment, width: width, offsetX: offsetX, opacity: opacity, interactive: interactive,
      onSettled: onSettled)
  }

  func updateNSView(_ container: LayerSlideContainer<Content>, context: Context) {
    let environment = context.environment
    let needsRoot = syncContent || container.environmentChanged(environment)

    container.update(
      rootView: needsRoot ? HostedRoot(content: content(), environment: environment) : nil,
      width: width, offsetX: offsetX, opacity: opacity, animated: animated,
      interactive: interactive, onSettled: onSettled)
  }

  // oxlint-disable-next-line visor/comments -- without an answer AppKit adds up the constraints of everything inside to find the size
  func sizeThatFits(_ proposal: ProposedViewSize, nsView: LayerSlideContainer<Content>, context: Context) -> CGSize? {
    proposal.replacingUnspecifiedDimensions(by: .zero)
  }
}

extension CALayer {
  // oxlint-disable-next-line visor/comments -- Core Animation draws the layer's own value again once an animation is over, so the caller sets the value it ends on
  func slide(_ keyPath: String, from: CGFloat, to: CGFloat, key: String) {
    let slide = CABasicAnimation(keyPath: keyPath)

    slide.fromValue = from
    slide.toValue = to
    slide.duration = DeskMotion.drawerDuration
    slide.timingFunction = DeskMotion.easeOutTiming
    add(slide, forKey: key)
  }

  func drawn(during key: String) -> CALayer { animation(forKey: key) == nil ? self : presentation() ?? self }
}

struct HostedRoot<Content: View>: View {
  let content: Content
  let environment: EnvironmentValues

  var body: some View {
    content.environment(\.self, environment)
  }
}

// oxlint-disable-next-line visor/comments -- an NSHostingView's root view doesn't follow the SwiftUI environment it sits in, so a change here hands the panel a new root
struct HostedLook: Equatable {
  private let scheme: ColorScheme
  private let reduceTransparency: Bool
  private let reduceMotion: Bool
  private let active: ControlActiveState

  init(_ environment: EnvironmentValues) {
    scheme = environment.colorScheme
    reduceTransparency = environment.accessibilityReduceTransparency
    reduceMotion = environment.accessibilityReduceMotion
    active = environment.controlActiveState
  }

  mutating func follow(_ environment: EnvironmentValues) -> Bool {
    let next = HostedLook(environment)

    defer { self = next }

    return next != self
  }
}

final class LayerSlideContainer<Content: View>: NSView {
  private let host: NSHostingView<HostedRoot<Content>>
  private var panelWidth: CGFloat
  private var currentOffsetX: CGFloat
  private var currentOpacity: Double
  private var interactive: Bool
  private var onSettled: ((Bool) -> Void)?
  private var look: HostedLook
  private var generation: UInt64 = 0
  private weak var shownIn: NSWindow?

  init(
    rootView: HostedRoot<Content>, environment: EnvironmentValues, width: CGFloat, offsetX: CGFloat,
    opacity: Double, interactive: Bool, onSettled: ((Bool) -> Void)?
  ) {
    host = NSHostingView(rootView: rootView)
    panelWidth = width
    currentOffsetX = offsetX
    currentOpacity = opacity
    self.interactive = interactive
    self.onSettled = onSettled
    look = HostedLook(environment)
    super.init(frame: .zero)

    wantsLayer = true
    clipsToBounds = true
    layerContentsRedrawPolicy = .never

    host.wantsLayer = true
    host.layerContentsRedrawPolicy = .never
    host.sizingOptions = []
    host.safeAreaRegions = []
    host.translatesAutoresizingMaskIntoConstraints = true
    addSubview(host)
    applyImmediate()
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError() }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    // oxlint-disable-next-line visor/comments -- SwiftUI moves this to another superview in the same window as the drawer toggles, which must not cut the slide short or lose its settle
    guard window !== shownIn else { return }

    shownIn = window

    // oxlint-disable-next-line visor/comments -- SwiftUI runs onAppear before a new view has its window, so a panel can already be sliding here, and that slide settles on its own
    guard window != nil, layer?.animation(forKey: "layerSlide.x") == nil else { return }

    generation &+= 1
    applyImmediate()
    notifySettled(gen: generation, open: interactive)
  }

  override func hitTest(_ point: NSPoint) -> NSView? {
    interactive ? super.hitTest(point) : nil
  }

  override func accessibilityChildren() -> [Any]? {
    interactive ? super.accessibilityChildren() : []
  }

  override func layout() {
    super.layout()

    let target = CGRect(x: 0, y: 0, width: panelWidth, height: bounds.height)

    if host.frame != target { host.frame = target }
  }

  func environmentChanged(_ environment: EnvironmentValues) -> Bool { look.follow(environment) }

  func update(
    rootView: HostedRoot<Content>?, width: CGFloat, offsetX: CGFloat, opacity: Double,
    animated: Bool, interactive: Bool, onSettled: ((Bool) -> Void)?
  ) {
    self.onSettled = onSettled
    let interactiveChanged = self.interactive != interactive
    self.interactive = interactive
    let sizeChanged = abs(panelWidth - width) > 0.5
    panelWidth = width

    if let rootView { host.rootView = rootView }

    if sizeChanged {
      let target = CGRect(x: 0, y: 0, width: panelWidth, height: bounds.height)

      if host.frame != target {
        host.frame = target
        host.layoutSubtreeIfNeeded()
      }
    }

    let offsetChanged = abs(currentOffsetX - offsetX) > 0.5
    let opacityChanged = abs(currentOpacity - opacity) > 0.001

    guard offsetChanged || opacityChanged || interactiveChanged else { return }

    let fromOffset = presentedOffsetX
    let fromOpacity = presentedOpacity
    let alreadyHidden =
      !interactive && !interactiveChanged && (host.layer?.opacity ?? 0) <= 0.001
      && layer?.animation(forKey: "layerSlide.x") == nil
    currentOffsetX = offsetX
    currentOpacity = opacity
    generation &+= 1
    let gen = generation

    guard animated, !alreadyHidden, offsetChanged || opacityChanged,
      let containerLayer = layer, let hostLayer = host.layer
    else {
      applyImmediate()
      notifySettled(gen: gen, open: interactive)
      return
    }

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    CATransaction.setCompletionBlock { [weak self] in
      MainActor.assumeIsolated {
        guard let self, self.generation == gen else { return }

        self.applyImmediate()
        self.onSettled?(self.interactive)
      }
    }

    if interactive, hostLayer.opacity < Float(opacity), !opacityChanged {
      hostLayer.removeAnimation(forKey: "layerSlide.opacity")
      hostLayer.opacity = Float(opacity)
    }

    if offsetChanged {
      containerLayer.sublayerTransform = CATransform3DMakeTranslation(offsetX, 0, 0)
      containerLayer.slide("sublayerTransform.translation.x", from: fromOffset, to: offsetX, key: "layerSlide.x")
    }

    if opacityChanged {
      hostLayer.opacity = Float(opacity)
      hostLayer.slide("opacity", from: CGFloat(fromOpacity), to: opacity, key: "layerSlide.opacity")
    }

    CATransaction.commit()
  }

  private func notifySettled(gen: UInt64, open: Bool) {
    guard onSettled != nil else { return }

    DispatchQueue.main.async { [weak self] in
      guard let self, self.generation == gen else { return }

      self.onSettled?(open)
    }
  }

  private var presentedOffsetX: CGFloat {
    layer?.drawn(during: "layerSlide.x").sublayerTransform.m41 ?? currentOffsetX
  }

  private var presentedOpacity: Float {
    host.layer?.drawn(during: "layerSlide.opacity").opacity ?? Float(currentOpacity)
  }

  private func applyImmediate() {
    guard let containerLayer = layer, let hostLayer = host.layer else { return }

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    containerLayer.removeAnimation(forKey: "layerSlide.x")
    hostLayer.removeAnimation(forKey: "layerSlide.opacity")
    containerLayer.sublayerTransform = CATransform3DMakeTranslation(currentOffsetX, 0, 0)
    hostLayer.opacity = interactive ? Float(currentOpacity) : 0
    CATransaction.commit()
  }
}
