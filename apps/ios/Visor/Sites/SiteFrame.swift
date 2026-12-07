import UIKit
import WebKit

@Observable
final class DesktopZoom {
  static let previewWidth: CGFloat = 112

  fileprivate(set) var screen = CGSize(width: 16, height: 10)
  fileprivate(set) var zoomedIn = false
  // oxlint-disable-next-line visor/comments
  /// The part of the screen in view, as fractions of its width and height.
  fileprivate(set) var shown = CGRect(x: 0, y: 0, width: 1, height: 1)
  fileprivate(set) var preview: UIImage?
  @ObservationIgnored fileprivate weak var frame: SiteFrame?

  func fit() { frame?.fit() }

  func look(at point: CGPoint) { frame?.look(at: point) }
}

// oxlint-disable-next-line visor/comments
/// Holds the page. The phone layout fills it. A desktop layout gets a window the size of a desktop screen, since
/// WebKit shapes a page's window like the web view it draws in, and the screen shows whole and zooms up to 100%.
final class SiteFrame: UIView, UIScrollViewDelegate, UIGestureRecognizerDelegate {
  let web: WKWebView
  // oxlint-disable-next-line visor/comments
  /// The desktop screen in points, the page's CSS pixels at 100%, or nil for the phone layout.
  var screen: CGSize? {
    didSet { if screen != oldValue { arrange() } }
  }

  private let desktop: DesktopZoom
  private let zoom = SiteZoom()
  private let canvas = UIView()
  private var whole: CGFloat = 1
  private var refit = true
  private var watching: [NSKeyValueObservation] = []
  private var previewing: Task<Void, Never>?
  private weak var held: UINavigationController?

  init(web: WKWebView, desktop: DesktopZoom) {
    self.web = web
    self.desktop = desktop
    super.init(frame: .zero)
    desktop.frame = self
    zoom.delegate = self
    zoom.isHidden = true
    zoom.addSubview(canvas)
    addSubview(zoom)
    addSubview(web)

    let doubleTap = UITapGestureRecognizer(target: self, action: #selector(zoomByTap))

    doubleTap.numberOfTapsRequired = 2
    doubleTap.delegate = self
    zoom.addGestureRecognizer(doubleTap)
    watching = [
      web.observe(\.isLoading) { [weak self] web, _ in
        MainActor.assumeIsolated { if !web.isLoading { self?.refreshPreview() } }
      },
      web.scrollView.observe(\.contentOffset) { [weak self] _, _ in
        MainActor.assumeIsolated { self?.refreshPreview(after: .milliseconds(300)) }
      },
    ]
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("Not from a storyboard") }

  override func layoutSubviews() {
    super.layoutSubviews()

    guard let screen else {
      web.frame = bounds

      return
    }

    // oxlint-disable-next-line visor/comments
    // The phone layout runs under the bars and insets itself; the screen keeps clear of them instead.
    let area = bounds.inset(by: safeAreaInsets)

    guard area.width > 0, area.height > 0, !zoom.isZooming, !zoom.isZoomBouncing else { return }

    let wasWhole = zoom.zoomScale <= whole * 1.001

    zoom.frame = area
    whole = min(area.width / screen.width, area.height / screen.height)
    zoom.minimumZoomScale = whole
    zoom.maximumZoomScale = max(1, whole)

    if refit || wasWhole {
      zoom.zoomScale = whole
      refit = false
    }

    publish()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    holdSwipesBack()
  }

  override func safeAreaInsetsDidChange() {
    super.safeAreaInsetsDidChange()
    setNeedsLayout()
  }

  // oxlint-disable-next-line visor/comments
  // WebKit makes the page's pinch only once a page can zoom, and may make another, so each touch puts the page's
  // pinch and drags behind the screen's before a gesture sees it.
  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    if screen != nil { zoom.lead(web) }

    return super.hitTest(point, with: event)
  }

  func viewForZooming(in scrollView: UIScrollView) -> UIView? { canvas }

  func scrollViewDidScroll(_ scrollView: UIScrollView) { publish() }

  func scrollViewDidZoom(_ scrollView: UIScrollView) { publish() }

  func scrollViewDidEndZooming(_ scrollView: UIScrollView, with view: UIView?, atScale scale: CGFloat) {
    refreshPreview()
  }

  // oxlint-disable-next-line visor/comments
  // WebKit's own double tap would zoom the page inside its window.
  func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer) -> Bool {
    (other as? UITapGestureRecognizer)?.numberOfTapsRequired == 2 && other.view?.isDescendant(of: web) == true
  }

  func fit() { zoom.setZoomScale(whole, animated: true) }

  func look(at point: CGPoint) {
    guard let screen else { return }

    let room = CGSize(
      width: max(0, zoom.contentSize.width - zoom.bounds.width),
      height: max(0, zoom.contentSize.height - zoom.bounds.height))

    zoom.contentOffset = CGPoint(
      x: min(room.width, max(0, point.x * screen.width * zoom.zoomScale - zoom.bounds.width / 2)),
      y: min(room.height, max(0, point.y * screen.height * zoom.zoomScale - zoom.bounds.height / 2)))
  }

  @objc private func zoomByTap(_ tap: UITapGestureRecognizer) {
    guard !desktop.zoomedIn else { return fit() }

    let point = tap.location(in: canvas)
    let size = zoom.bounds.size

    zoom.zoom(
      to: CGRect(origin: CGPoint(x: point.x - size.width / 2, y: point.y - size.height / 2), size: size), animated: true
    )
  }

  private func arrange() {
    previewing?.cancel()
    desktop.preview = nil

    guard let screen else {
      zoom.isHidden = true
      zoom.page = nil
      insertSubview(web, belowSubview: zoom)
      web.scrollView.contentInsetAdjustmentBehavior = .automatic
      desktop.zoomedIn = false
      holdSwipesBack()
      setNeedsLayout()

      return
    }

    zoom.zoomScale = 1
    canvas.frame = CGRect(origin: .zero, size: screen)
    canvas.addSubview(web)
    web.frame = canvas.bounds
    web.scrollView.contentInsetAdjustmentBehavior = .never
    zoom.page = web.scrollView
    zoom.contentSize = screen
    zoom.isHidden = false
    desktop.screen = screen
    refit = true
    setNeedsLayout()
  }

  private func publish() {
    guard let screen else { return }

    let seen = zoom.convert(zoom.bounds, to: canvas).intersection(canvas.bounds)
    let shown = CGRect(
      x: seen.minX / screen.width, y: seen.minY / screen.height, width: seen.width / screen.width,
      height: seen.height / screen.height)
    let zoomedIn = zoom.zoomScale > whole * 1.02

    if desktop.shown != shown { desktop.shown = shown }

    guard desktop.zoomedIn != zoomedIn else { return }

    desktop.zoomedIn = zoomedIn
    holdSwipesBack()
    refreshPreview()
  }

  // oxlint-disable-next-line visor/comments
  // Zoomed in, a drag past the screen's edge would go back instead, through WebKit's edge swipe or the swipe iOS 26
  // takes anywhere on a navigation stack's content. The stack is kept, since a popped screen has none to give back.
  private func holdSwipesBack() {
    let hold = desktop.zoomedIn && window != nil

    web.allowsBackForwardNavigationGestures = !hold

    if hold, held == nil { held = owner?.navigationController }

    held?.interactivePopGestureRecognizer?.isEnabled = !hold
    held?.interactiveContentPopGestureRecognizer?.isEnabled = !hold

    if !hold { held = nil }
  }

  private var owner: UIViewController? {
    var responder = next

    while let current = responder {
      if let controller = current as? UIViewController { return controller }

      responder = current.next
    }

    return nil
  }

  private func refreshPreview(after delay: Duration = .zero) {
    previewing?.cancel()

    guard desktop.zoomedIn else { return }

    previewing = Task { [weak self] in
      try? await Task.sleep(for: delay)

      guard let self, !Task.isCancelled else { return }

      let shot = WKSnapshotConfiguration()

      shot.rect = web.bounds
      shot.snapshotWidth = NSNumber(value: Double(DesktopZoom.previewWidth))

      if let image = try? await web.takeSnapshot(configuration: shot), !Task.isCancelled { desktop.preview = image }
    }
  }
}

// oxlint-disable-next-line visor/comments
/// Keeps the screen centered while it's smaller than the area. A drag that can move the screen pans it, and what it
/// pulls past the screen's edge scrolls the page; one that can't scrolls the page from the start.
final class SiteZoom: UIScrollView {
  weak var page: UIScrollView?
  private let led = NSHashTable<UIGestureRecognizer>.weakObjects()
  private var start: (screen: CGPoint, page: CGPoint)?

  override init(frame: CGRect) {
    super.init(frame: frame)
    contentInsetAdjustmentBehavior = .never
    showsHorizontalScrollIndicator = false
    showsVerticalScrollIndicator = false
    delaysContentTouches = false
    scrollsToTop = false
    bounces = false
    panGestureRecognizer.addTarget(self, action: #selector(carry))
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("Not from a storyboard") }

  override func layoutSubviews() {
    super.layoutSubviews()

    guard let content = delegate?.viewForZooming?(in: self) else { return }

    content.frame.origin = CGPoint(
      x: max(0, (bounds.width - content.frame.width) / 2), y: max(0, (bounds.height - content.frame.height) / 2))
  }

  override func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool {
    guard gesture === panGestureRecognizer else { return super.gestureRecognizerShouldBegin(gesture) }

    let velocity = panGestureRecognizer.velocity(in: self)
    let pull = velocity == .zero ? panGestureRecognizer.translation(in: self) : velocity
    let room = room
    let moves =
      abs(pull.x) > abs(pull.y)
      ? (pull.x < 0 ? contentOffset.x < room.x - 1 : contentOffset.x > 1)
      : (pull.y < 0 ? contentOffset.y < room.y - 1 : contentOffset.y > 1)

    return moves && super.gestureRecognizerShouldBegin(gesture)
  }

  func lead(_ web: WKWebView) {
    let pairs: [(UIGestureRecognizer?, UIGestureRecognizer)] =
      [(web.scrollView.pinchGestureRecognizer, pinchGestureRecognizer ?? panGestureRecognizer)]
      + [web.scrollView.panGestureRecognizer].map { ($0, panGestureRecognizer) }
      + (web.gestureRecognizers ?? []).filter { $0 is UIPanGestureRecognizer }.map { ($0, panGestureRecognizer) }

    for case (let follower?, let leader) in pairs where !led.contains(follower) {
      follower.require(toFail: leader)
      led.add(follower)
    }
  }

  private var room: CGPoint {
    CGPoint(x: max(0, contentSize.width - bounds.width), y: max(0, contentSize.height - bounds.height))
  }

  @objc private func carry(_ pan: UIPanGestureRecognizer) {
    guard let page else { return }

    switch pan.state {
    case .began:
      start = (contentOffset, page.contentOffset)
    case .changed:
      guard let start else { return }

      let drag = pan.translation(in: self)
      let wanted = CGPoint(x: start.screen.x - drag.x, y: start.screen.y - drag.y)
      let past = CGPoint(
        x: wanted.x - min(room.x, max(0, wanted.x)), y: wanted.y - min(room.y, max(0, wanted.y)))
      let limit = CGPoint(
        x: max(0, page.contentSize.width - page.bounds.width), y: max(0, page.contentSize.height - page.bounds.height))

      page.contentOffset = CGPoint(
        x: min(limit.x, max(0, start.page.x + past.x / zoomScale)),
        y: min(limit.y, max(0, start.page.y + past.y / zoomScale)))
    default:
      start = nil
    }
  }
}
