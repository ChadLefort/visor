import AppKit
import SwiftUI

struct SidebarSlideAnchor: NSViewRepresentable {
  let slide: SidebarSlide

  func makeNSView(context: Context) -> SidebarSlideAnchorView {
    SidebarSlideAnchorView(slide: slide)
  }

  func updateNSView(_ view: SidebarSlideAnchorView, context: Context) {
    view.slide = slide
  }
}

final class SidebarSlideAnchorView: NSView {
  var slide: SidebarSlide

  init(slide: SidebarSlide) {
    self.slide = slide
    super.init(frame: .zero)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError() }

  override func hitTest(_ point: NSPoint) -> NSView? { nil }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    if window != nil {
      slide.attach(to: self)
    } else {
      slide.detach(from: self)
    }
  }

  override func layout() {
    super.layout()
    slide.checkLayoutPhase()
  }
}

// oxlint-disable-next-line visor/comments -- Core Animation clips a layer mask to the layer's own bounds and NSTableView drops rows outside its ancestor bounds
/// Keeps the sidebar hosted at its full open width above the split view so collapsing the column to the rail never
/// clips the layer mask or destroys the sidebar list's rows.
struct SidebarLayerHost<Content: View>: NSViewRepresentable {
  let slide: SidebarSlide
  let openWidth: CGFloat
  let rail: CGFloat
  let wingInteractive: Bool
  let hidden: Bool
  @ViewBuilder let content: () -> Content

  func makeNSView(context: Context) -> SidebarLayerContainer<Content> {
    SidebarLayerContainer(
      slide: slide, rootView: SidebarLayerRoot(content: content(), environment: context.environment),
      environment: context.environment, openWidth: openWidth, rail: rail, wingInteractive: wingInteractive,
      hidden: hidden)
  }

  func updateNSView(_ container: SidebarLayerContainer<Content>, context: Context) {
    let environment = context.environment
    let needsRoot = container.environmentChanged(environment)

    container.update(
      slide: slide,
      rootView: needsRoot ? SidebarLayerRoot(content: content(), environment: environment) : nil,
      openWidth: openWidth, rail: rail, wingInteractive: wingInteractive, hidden: hidden)
  }
}

private struct SidebarLayerRoot<Content: View>: View {
  let content: Content
  let environment: EnvironmentValues

  var body: some View {
    content.environment(\.self, environment)
  }
}

final class SidebarLayerContainer<Content: View>: NSView {
  private var slide: SidebarSlide
  private let host: NSHostingView<SidebarLayerRoot<Content>>
  private var openWidth: CGFloat
  private var railWidth: CGFloat
  private var wingInteractive: Bool
  private var lastColorScheme: ColorScheme
  private var lastReduceTransparency: Bool
  private var lastReduceMotion: Bool
  private var lastControlActiveState: ControlActiveState

  fileprivate init(
    slide: SidebarSlide, rootView: SidebarLayerRoot<Content>, environment: EnvironmentValues,
    openWidth: CGFloat, rail: CGFloat, wingInteractive: Bool, hidden: Bool
  ) {
    self.slide = slide
    host = NSHostingView(rootView: rootView)
    self.openWidth = openWidth
    railWidth = rail
    self.wingInteractive = wingInteractive
    lastColorScheme = environment.colorScheme
    lastReduceTransparency = environment.accessibilityReduceTransparency
    lastReduceMotion = environment.accessibilityReduceMotion
    lastControlActiveState = environment.controlActiveState
    super.init(frame: .zero)

    wantsLayer = true
    clipsToBounds = false
    layerContentsRedrawPolicy = .never
    isHidden = hidden

    host.wantsLayer = true
    host.layerContentsRedrawPolicy = .never
    host.sizingOptions = []
    host.safeAreaRegions = []
    host.translatesAutoresizingMaskIntoConstraints = true
    addSubview(host)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError() }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    if window != nil {
      slide.attachHost(self)
      slide.updateMaskHeight()
    } else {
      slide.detachHost(self)
    }
  }

  override func layout() {
    super.layout()

    let target = CGRect(x: 0, y: 0, width: openWidth, height: bounds.height)

    if host.frame != target { host.frame = target }

    slide.updateMaskHeight()
  }

  override func hitTest(_ point: NSPoint) -> NSView? {
    guard !isHidden else { return nil }

    let local = convert(point, from: superview)

    guard bounds.contains(local) else { return nil }

    if !wingInteractive, local.x > railWidth { return nil }

    return super.hitTest(point)
  }

  func environmentChanged(_ environment: EnvironmentValues) -> Bool {
    let changed =
      environment.colorScheme != lastColorScheme
      || environment.accessibilityReduceTransparency != lastReduceTransparency
      || environment.accessibilityReduceMotion != lastReduceMotion
      || environment.controlActiveState != lastControlActiveState

    if changed {
      lastColorScheme = environment.colorScheme
      lastReduceTransparency = environment.accessibilityReduceTransparency
      lastReduceMotion = environment.accessibilityReduceMotion
      lastControlActiveState = environment.controlActiveState
    }

    return changed
  }

  fileprivate func update(
    slide: SidebarSlide, rootView: SidebarLayerRoot<Content>?,
    openWidth: CGFloat, rail: CGFloat, wingInteractive: Bool, hidden: Bool
  ) {
    self.slide = slide
    railWidth = rail
    self.wingInteractive = wingInteractive

    if isHidden != hidden { isHidden = hidden }

    if let rootView { host.rootView = rootView }

    if abs(self.openWidth - openWidth) > 0.5 {
      self.openWidth = openWidth
      let target = CGRect(x: 0, y: 0, width: openWidth, height: bounds.height)

      if host.frame != target { host.frame = target }
    }
  }
}

final class SlideDisplayHook: NSView {
  var onDisplay: (() -> Void)?

  override init(frame: NSRect) {
    super.init(frame: frame)
    wantsLayer = true
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError() }

  override var wantsUpdateLayer: Bool { true }

  override func hitTest(_ point: NSPoint) -> NSView? { nil }

  override func layout() {
    super.layout()
    onDisplay?()
  }

  override func viewWillDraw() {
    super.viewWillDraw()
    onDisplay?()
  }

  override func updateLayer() {
    onDisplay?()
  }
}
