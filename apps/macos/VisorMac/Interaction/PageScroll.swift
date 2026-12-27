import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- SwiftUI updates every view on a page (its place, hover, hints and window drag region) for each frame a ScrollView around it scrolls
/// A page that scrolls as fast as the display draws, however much is on it: only its finished layer moves while it
/// scrolls. For pages built whole; a long list builds its rows as they scroll in, which this never tells it.
struct PageScroll<Content: View>: View {
  var refresh: (@MainActor () async -> Void)?
  @ViewBuilder let content: Content
  @State private var fades = ScrollFadeState()
  @State private var pull = PullRefreshState()

  var body: some View {
    PageScrollSurface(
      content: content, held: pull.refreshing ? PullRefreshRules.shared.appear : 0,
      moved: { fades.reach = $0 }, pulled: pulled, dragged: dragged
    )
    .edgeFades(fades)
    .modifier(PageReload(pull: refresh == nil ? nil : pull) { if pull.beginRefresh() { run() } })
  }

  private func pulled(_ offset: CGFloat) {
    guard refresh != nil, pull.edgeChanged(top: 0, offset: offset) else { return }

    NSHapticFeedbackManager.defaultPerformer.perform(.alignment, performanceTime: .now)
  }

  private func dragged(_ dragging: Bool) {
    if refresh != nil, pull.phaseChanged(interacting: dragging) { run() }
  }

  private func run() {
    Task {
      defer { pull.endRefresh() }
      await refresh?()
    }
  }
}

private struct PageReload: ViewModifier {
  let pull: PullRefreshState?
  let reload: () -> Void

  func body(content: Content) -> some View {
    if let pull {
      content.reloadKey(reload).overlay { PullRing(state: pull) }
    } else {
      content
    }
  }
}

private struct PageScrollSurface<Content: View>: NSViewRepresentable {
  let content: Content
  let held: CGFloat
  let moved: (ScrollFadeReach) -> Void
  let pulled: (CGFloat) -> Void
  let dragged: (Bool) -> Void

  func makeNSView(context: Context) -> PageScrollView<Content> {
    PageScrollView(HostedRoot(content: content, environment: context.environment))
  }

  func updateNSView(_ view: PageScrollView<Content>, context: Context) {
    view.moved = moved
    view.pulled = pulled
    view.dragged = dragged
    view.steps = context.environment.arrowSteps
    view.hasVerticalScroller = ![.hidden, .never].contains(context.environment.verticalScrollIndicatorVisibility)
    view.show(HostedRoot(content: content, environment: context.environment))
    view.hold(held)
  }

  func sizeThatFits(_ proposal: ProposedViewSize, nsView: PageScrollView<Content>, context: Context) -> CGSize? {
    proposal.replacingUnspecifiedDimensions(by: .zero)
  }
}

@MainActor
protocol PageScrolling: NSScrollView {
  var page: NSView { get }
  var steps: TakeArrowStep? { get }
  func settle()
}

extension PageScrolling {
  func read(_ motion: VimMotion, count: Int) -> Bool {
    guard let steps, let direction = motion.direction else {
      return VimScroller.scroll(self, by: motion, count: count)
    }

    for _ in 0..<count { steps(direction) }

    return true
  }
}

extension VimMotion {
  fileprivate var direction: MoveCommandDirection? {
    switch self {
    case .down: .down
    case .up: .up
    case .left: .left
    case .right: .right
    default: nil
    }
  }
}

private struct PageRoot<Content: View>: View {
  let content: HostedRoot<Content>
  let resized: () -> Void

  var body: some View {
    content
      .fixedSize(horizontal: false, vertical: true)
      .onGeometryChange(for: CGFloat.self) {
        $0.size.height
      } action: { _ in
        resized()
      }
      .frame(minHeight: 0, alignment: .top)
  }
}

final class PageScrollView<Content: View>: NSScrollView, PageScrolling {
  private static var rest: TimeInterval { 0.12 }

  var moved: (ScrollFadeReach) -> Void = { _ in }
  var pulled: (CGFloat) -> Void = { _ in }
  var dragged: (Bool) -> Void = { _ in }
  var steps: TakeArrowStep?
  private let host: NSHostingController<PageRoot<Content>>
  private let still = StillClipView()
  private let room = PageRoomView()
  private var measured: CGSize?
  private var reach = ScrollFadeReach()
  private var offset: CGFloat = 0
  private var pointer: Any?

  init(_ root: HostedRoot<Content>) {
    host = NSHostingController(rootView: PageRoot(content: root) {})
    super.init(frame: .zero)
    show(root)

    drawsBackground = false
    autohidesScrollers = true
    verticalScrollElasticity = .allowed
    horizontalScrollElasticity = .none
    automaticallyAdjustsContentInsets = false

    host.sizingOptions = []
    host.safeAreaRegions = []
    host.view.focusRingType = .none
    host.view.translatesAutoresizingMaskIntoConstraints = true

    room.page = host.view
    documentView = room
    still.wantsLayer = true
    still.drawsBackground = false
    still.documentView = host.view
    addSubview(still, positioned: .above, relativeTo: contentView)

    contentView.postsBoundsChangedNotifications = true
    NotificationCenter.default.addObserver(
      self, selector: #selector(scrolled), name: NSView.boundsDidChangeNotification, object: contentView)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  // oxlint-disable-next-line visor/comments -- AppKit walks every subview of a view that answers mouseDownCanMoveWindow during _resetDragMargins
  override var mouseDownCanMoveWindow: Bool { false }

  var page: NSView { host.view }

  private var glide: CGFloat { still.bounds.minY - contentView.bounds.minY }

  func show(_ root: HostedRoot<Content>) {
    host.rootView = PageRoot(content: root) { [weak self] in
      self?.measured = nil
      self?.needsLayout = true
    }
  }

  func hold(_ gap: CGFloat) {
    guard contentInsets.top != gap else { return }

    contentInsets.top = gap

    if contentView.bounds.minY <= 0 { VimScroller.move(self, to: -gap) }
  }

  override func layout() {
    super.layout()

    let shown = contentView.frame

    guard shown.width > 0 else { return }

    if still.frame != shown { still.frame = shown }

    if measured?.width != shown.width {
      let height = host.sizeThatFits(in: CGSize(width: shown.width, height: .greatestFiniteMagnitude)).height

      measured = CGSize(width: shown.width, height: height)
    }

    guard let page = measured else { return }

    if host.view.frame.size != page { host.view.setFrameSize(page) }
    if room.frame.size != page { room.setFrameSize(page) }

    tell()
  }

  // oxlint-disable-next-line visor/comments -- NSScrollView moves its clip view for a scroller that is always shown
  override func tile() {
    super.tile()

    if still.frame != contentView.frame { needsLayout = true }
  }

  override func scrollWheel(with event: NSEvent) {
    super.scrollWheel(with: event)

    if !event.phase.isDisjoint(with: [.began, .changed]) { dragged(true) }
    if !event.phase.isDisjoint(with: [.ended, .cancelled]) { dragged(false) }
  }

  override func viewWillMove(toWindow next: NSWindow?) {
    super.viewWillMove(toWindow: next)

    guard next !== window else { return }

    settle()

    if window?.firstResponder === room { window?.makeFirstResponder(nil) }
  }

  // oxlint-disable-next-line visor/comments -- NSWindow hit tests a press once before it sends it, also one that only brings it forward, and SwiftUI keeps the ones a gesture wants
  /// A press anywhere on the page gives it the keys, unless what was pressed takes them.
  override func hitTest(_ point: NSPoint) -> NSView? {
    let hit = super.hitTest(point)

    if hit != nil, window?.isKeyWindow == true, NSApp.currentEvent?.type == .leftMouseDown {
      perform(#selector(takeKeys), with: nil, afterDelay: 0)
    }

    return hit
  }

  @objc private func takeKeys() {
    guard let window, (window.firstResponder as? NSView)?.isDescendant(of: self) != true else { return }

    window.makeFirstResponder(room)
  }

  @objc private func scrolled() {
    drawAt(glide)
    tell()
    watchPointer()
    NSObject.cancelPreviousPerformRequests(withTarget: self, selector: #selector(settle), object: nil)
    perform(#selector(settle), with: nil, afterDelay: Self.rest, inModes: [.common])
  }

  // oxlint-disable-next-line visor/comments -- moving an NSHostingView in its window updates every view in it
  /// Has AppKit and SwiftUI put the page where it's drawn, which hovering and clicking go by.
  @objc func settle() {
    NSObject.cancelPreviousPerformRequests(withTarget: self, selector: #selector(settle), object: nil)

    if let pointer { NSEvent.removeMonitor(pointer) }

    pointer = nil

    guard glide != 0 else { return }

    CATransaction.begin()
    still.setBoundsOrigin(CGPoint(x: 0, y: contentView.bounds.minY))
    drawAt(0)
    CATransaction.commit()
    VimWindowOverlay.refreshAll()
  }

  private func drawAt(_ glide: CGFloat) {
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    still.layer?.sublayerTransform = CATransform3DMakeTranslation(0, glide, 0)
    CATransaction.commit()
  }

  private func tell() {
    let y = contentView.bounds.minY
    var next = ScrollFadeReach()

    next.top = ScrollFadeReach.fade(y)
    next.bottom = ScrollFadeReach.fade(room.frame.height - contentView.bounds.height - y)

    let pull = min(y, 0)
    let (fades, pulls) = (next != reach, pull != offset)

    guard fades || pulls else { return }

    reach = next
    offset = pull

    // oxlint-disable-next-line visor/comments -- SwiftUI forbids changing observed state while it updates a view
    Task {
      if fades { moved(next) }
      if pulls { pulled(pull) }
    }
  }

  // oxlint-disable-next-line visor/comments -- AppKit sends mouse moves straight to the views its tracking areas name
  /// Until the page settles, the pointer is over something else than AppKit thinks: a press settles it first, and
  /// moves wait for it.
  private func watchPointer() {
    guard pointer == nil else { return }

    pointer = NSEvent.addLocalMonitorForEvents(
      matching: [.mouseMoved, .leftMouseDown, .rightMouseDown, .otherMouseDown]
    ) { [weak self] event in
      MainActor.assumeIsolated { self?.passes(event) ?? true } ? event : nil
    }
  }

  private func passes(_ event: NSEvent) -> Bool {
    guard event.window === window else { return true }

    if event.type == .mouseMoved { return !bounds.contains(convert(event.locationInWindow, from: nil)) }

    settle()

    return true
  }
}

extension NSResponder {
  var pageScroll: (any PageScrolling)? {
    ((self as? NSView)?.scrollAround as? any PageScrolling).flatMap {
      $0.documentView === self || $0.page === self ? $0 : nil
    }
  }
}

extension NSView {
  // oxlint-disable-next-line visor/comments -- AppKit's enclosingScrollView is nil outside the scroll view's own contentView
  var scrollAround: NSScrollView? {
    sequence(first: self, next: \.superview).dropFirst().lazy.compactMap { $0 as? NSScrollView }.first
  }
}

extension NSScrollView {
  func pageRect(_ rect: NSRect, from view: NSView) -> NSRect {
    (self as? any PageScrolling)?.settle()

    return view.convert(rect, to: documentView)
  }
}

extension View {
  func revealed(_ reveals: Bool) -> some View { background { RevealAnchor(reveals: reveals) } }
}

private struct RevealAnchor: NSViewRepresentable {
  let reveals: Bool

  func makeNSView(context: Context) -> RevealAnchorView { RevealAnchorView() }

  func updateNSView(_ view: RevealAnchorView, context: Context) { view.reveals = reveals }
}

private final class RevealAnchorView: NSView {
  var reveals = false {
    didSet {
      if reveals, !oldValue, let scroll = scrollAround {
        VimScroller.reveal(scroll.pageRect(bounds, from: self), in: scroll)
      }
    }
  }

  override func hitTest(_ point: NSPoint) -> NSView? { nil }
}

private final class StillClipView: NSClipView {
  override var mouseDownCanMoveWindow: Bool { false }

  // oxlint-disable-next-line visor/comments -- NSClipView scrolls to where it already is when its document changes size
  override func scroll(to point: NSPoint) {
    guard point != bounds.origin, let scroll = scrollAround else { return }

    scroll.contentView.scroll(to: point)
    scroll.reflectScrolledClipView(scroll.contentView)
  }
}

private final class PageRoomView: NSView {
  weak var page: NSView?

  override var isFlipped: Bool { true }

  override var acceptsFirstResponder: Bool { true }

  override func accessibilityChildren() -> [Any]? { page.map { [$0] } }
}
