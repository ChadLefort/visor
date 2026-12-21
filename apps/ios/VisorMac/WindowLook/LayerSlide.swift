import AppKit
import QuartzCore
import SwiftUI

// oxlint-disable-next-line visor/comments -- SwiftUI .offset steps AppKit scroll/table hosts on the main thread every frame
/// Hosts an already laid-out SwiftUI panel inside a clipped layer-backed view and slides it on the GPU render server
/// with Core Animation sublayerTransform, avoiding main-thread SwiftUI and AppKit layout passes during the slide.
struct LayerSlide<Content: View>: NSViewRepresentable {
  let width: CGFloat
  let offsetX: CGFloat
  let opacity: Double
  let animated: Bool
  let duration: Double
  let interactive: Bool
  let syncContent: Bool
  var onSettled: ((Bool) -> Void)?
  @ViewBuilder let content: () -> Content

  func makeNSView(context: Context) -> LayerSlideContainer<Content> {
    LayerSlideContainer(
      rootView: LayerSlideRoot(content: content(), environment: context.environment),
      environment: context.environment, width: width, offsetX: offsetX, opacity: opacity, interactive: interactive,
      onSettled: onSettled)
  }

  func updateNSView(_ container: LayerSlideContainer<Content>, context: Context) {
    let environment = context.environment
    let needsRoot = syncContent || container.environmentChanged(environment)

    container.update(
      rootView: needsRoot ? LayerSlideRoot(content: content(), environment: environment) : nil,
      width: width, offsetX: offsetX, opacity: opacity, animated: animated, duration: duration,
      interactive: interactive, onSettled: onSettled)
  }
}

struct LayerSlideRoot<Content: View>: View {
  let content: Content
  let environment: EnvironmentValues

  var body: some View {
    content.environment(\.self, environment)
  }
}

final class LayerSlideContainer<Content: View>: NSView {
  private let host: NSHostingView<LayerSlideRoot<Content>>
  private var panelWidth: CGFloat
  private var currentOffsetX: CGFloat
  private var currentOpacity: Double
  private var interactive: Bool
  private var onSettled: ((Bool) -> Void)?
  private var lastColorScheme: ColorScheme
  private var lastReduceTransparency: Bool
  private var lastReduceMotion: Bool
  private var generation: UInt64 = 0

  init(
    rootView: LayerSlideRoot<Content>, environment: EnvironmentValues, width: CGFloat, offsetX: CGFloat,
    opacity: Double, interactive: Bool, onSettled: ((Bool) -> Void)?
  ) {
    host = NSHostingView(rootView: rootView)
    panelWidth = width
    currentOffsetX = offsetX
    currentOpacity = opacity
    self.interactive = interactive
    self.onSettled = onSettled
    lastColorScheme = environment.colorScheme
    lastReduceTransparency = environment.accessibilityReduceTransparency
    lastReduceMotion = environment.accessibilityReduceMotion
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

    if window != nil {
      generation &+= 1
      applyImmediate()
    }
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

  func environmentChanged(_ environment: EnvironmentValues) -> Bool {
    let changed =
      environment.colorScheme != lastColorScheme
      || environment.accessibilityReduceTransparency != lastReduceTransparency
      || environment.accessibilityReduceMotion != lastReduceMotion

    if changed {
      lastColorScheme = environment.colorScheme
      lastReduceTransparency = environment.accessibilityReduceTransparency
      lastReduceMotion = environment.accessibilityReduceMotion
    }

    return changed
  }

  func update(
    rootView: LayerSlideRoot<Content>?, width: CGFloat, offsetX: CGFloat, opacity: Double,
    animated: Bool, duration: Double, interactive: Bool, onSettled: ((Bool) -> Void)?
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
    let alreadyHidden = !interactive && !interactiveChanged && (host.layer?.opacity ?? 0) <= 0.001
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

    let timing = CAMediaTimingFunction(controlPoints: 0.2, 0, 0, 1)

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
      let anim = CABasicAnimation(keyPath: "sublayerTransform.translation.x")

      anim.fromValue = fromOffset
      anim.toValue = offsetX
      anim.duration = duration
      anim.timingFunction = timing
      containerLayer.sublayerTransform = CATransform3DMakeTranslation(offsetX, 0, 0)
      containerLayer.add(anim, forKey: "layerSlide.x")
    }

    if opacityChanged {
      let anim = CABasicAnimation(keyPath: "opacity")

      anim.fromValue = fromOpacity
      anim.toValue = Float(opacity)
      anim.duration = duration
      anim.timingFunction = timing
      hostLayer.opacity = Float(opacity)
      hostLayer.add(anim, forKey: "layerSlide.opacity")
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
    if layer?.animation(forKey: "layerSlide.x") != nil, let presented = layer?.presentation()?.sublayerTransform.m41 {
      return presented
    }

    return layer?.sublayerTransform.m41 ?? currentOffsetX
  }

  private var presentedOpacity: Float {
    if host.layer?.animation(forKey: "layerSlide.opacity") != nil, let presented = host.layer?.presentation()?.opacity {
      return presented
    }

    return host.layer?.opacity ?? Float(currentOpacity)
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

#if DEBUG
  @MainActor
  protocol LayerSlideInspectable: NSView {
    var slideDebugSnapshot: LayerSlideSnapshot { get }
  }

  struct LayerSlideSnapshot {
    let frame: CGRect
    let hostFrame: CGRect
    let panelWidth: CGFloat
    let modelOffsetX: CGFloat
    let layerOffsetX: CGFloat
    let presentedOffsetX: CGFloat
    let modelOpacity: Double
    let hostOpacity: Float
    let presentedOpacity: Float
    let interactive: Bool
    let containerAnimations: [String]
    let hostAnimations: [String]
  }

  extension LayerSlideContainer: LayerSlideInspectable {
    var slideDebugSnapshot: LayerSlideSnapshot {
      LayerSlideSnapshot(
        frame: convert(bounds, to: nil),
        hostFrame: host.convert(host.bounds, to: nil),
        panelWidth: panelWidth,
        modelOffsetX: currentOffsetX,
        layerOffsetX: layer?.sublayerTransform.m41 ?? .nan,
        presentedOffsetX: layer?.presentation()?.sublayerTransform.m41 ?? .nan,
        modelOpacity: currentOpacity,
        hostOpacity: host.layer?.opacity ?? .nan,
        presentedOpacity: host.layer?.presentation()?.opacity ?? .nan,
        interactive: interactive,
        containerAnimations: layer?.animationKeys() ?? [],
        hostAnimations: host.layer?.animationKeys() ?? []
      )
    }
  }
#endif
