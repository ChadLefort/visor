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
  let wingInteractive: Bool
  let hidden: Bool
  @ViewBuilder let content: () -> Content

  func makeNSView(context: Context) -> SidebarLayerContainer<Content> {
    SidebarLayerContainer(
      slide: slide, rootView: HostedRoot(content: content(), environment: context.environment),
      environment: context.environment, openWidth: openWidth, wingInteractive: wingInteractive,
      hidden: hidden)
  }

  func updateNSView(_ container: SidebarLayerContainer<Content>, context: Context) {
    let environment = context.environment
    let needsRoot = container.environmentChanged(environment)

    container.update(
      slide: slide,
      rootView: needsRoot ? HostedRoot(content: content(), environment: environment) : nil,
      openWidth: openWidth, wingInteractive: wingInteractive, hidden: hidden)
  }

  // oxlint-disable-next-line visor/comments -- AppKit adds up the constraints of every row to find a view's own size
  /// The sidebar takes the space it is given. Without an answer AppKit goes through its whole list for one on every
  /// frame it scrolls.
  func sizeThatFits(
    _ proposal: ProposedViewSize, nsView: SidebarLayerContainer<Content>, context: Context
  ) -> CGSize? {
    proposal.replacingUnspecifiedDimensions(by: .zero)
  }
}

final class SidebarLayerContainer<Content: View>: NSView, WindowPart {
  private var slide: SidebarSlide
  private let host: NSHostingView<HostedRoot<Content>>
  private var openWidth: CGFloat
  private var wingInteractive: Bool
  private var look: HostedLook

  fileprivate init(
    slide: SidebarSlide, rootView: HostedRoot<Content>, environment: EnvironmentValues,
    openWidth: CGFloat, wingInteractive: Bool, hidden: Bool
  ) {
    self.slide = slide
    host = NSHostingView(rootView: rootView)
    self.openWidth = openWidth
    self.wingInteractive = wingInteractive
    look = HostedLook(environment)
    super.init(frame: .zero)

    wantsLayer = true
    clipsToBounds = false
    layerContentsRedrawPolicy = .never
    isHidden = hidden

    host.wantsLayer = true
    host.layerContentsRedrawPolicy = .never
    host.sizingOptions = []
    host.safeAreaRegions = []
    // oxlint-disable-next-line visor/comments -- AppKit rings a first-responder hosting view around its focused SwiftUI item
    // Clicking the rail makes this hosting view the first responder, and AppKit then draws its own focus ring around
    // the rail, which .focusEffectDisabled() doesn't reach. The rail and sidebar show Vim's rings instead.
    host.focusRingType = .none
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

    if !wingInteractive, local.x > SidebarPanel.railColumn { return nil }

    return super.hitTest(point)
  }

  func environmentChanged(_ environment: EnvironmentValues) -> Bool { look.follow(environment) }

  fileprivate func update(
    slide: SidebarSlide, rootView: HostedRoot<Content>?,
    openWidth: CGFloat, wingInteractive: Bool, hidden: Bool
  ) {
    self.slide = slide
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

// oxlint-disable-next-line visor/comments -- AppKit re-entrancy during layout
/// Calls back in the display pass of the next AppKit commit, after layout, where views AppKit is still laying out can
/// be moved.
final class DisplayPassHook: NSView {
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
