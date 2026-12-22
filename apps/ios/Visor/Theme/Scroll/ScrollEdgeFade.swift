import SwiftUI

#if os(macOS)
  import AppKit
#endif

extension View {
  func scrollEdgeFades(_ axes: Axis.Set = .vertical, pinnedTop: CGFloat = 0) -> some View {
    #if os(macOS)
      modifier(ScrollEdgeFades(axes: axes, pinnedTop: pinnedTop))
    #else
      self
    #endif
  }
}

#if os(macOS)
  @Observable @MainActor
  private final class ScrollFadeState {
    var reach = ScrollFadeReach()
    var native = false
  }

  private struct ScrollEdgeFades: ViewModifier {
    let axes: Axis.Set
    let pinnedTop: CGFloat
    @State private var state = ScrollFadeState()

    func body(content: Content) -> some View {
      let tracked =
        content
        .scrollEdgeEffectHidden(true, for: .all)
        .onScrollGeometryChange(for: ScrollFadeReach.self) {
          ScrollFadeReach($0, axes: axes, topInset: pinnedTop)
        } action: { _, next in
          if !state.native { state.native = true }
          if state.reach != next { state.reach = next }
        }
        .background {
          ScrollFallbackHost(axes: axes, pinnedTop: pinnedTop, state: state)
        }
        .debugScrollOffset(axes: axes)

      if axes.isEmpty {
        tracked
      } else {
        // oxlint-disable-next-line visor/comments -- branching `tracked` out of `.mask` on dynamic reach resets ScrollView identity
        // Keep `tracked` in one structural slot so toggling fades on scroll never resets scroll state;
        // `ScrollFadeMask` returns plain `Color.black` when no edge fades and isolates `state.reach` reads.
        // oxlint-disable-next-line visor/comments -- a mask clips to its own frame; scrollClipDisabled content draws past it
        // A mask clips to its frame, so on an axis that doesn't fade it reaches past the edges and leaves shadows and
        // focus rings of a scroll view with scrollClipDisabled() whole.
        tracked.mask {
          ScrollFadeMask(axes: axes, state: state)
            .padding(axes.contains(.vertical) ? [] : .vertical, -Space.lg)
            .padding(axes.contains(.horizontal) ? [] : .horizontal, -Space.lg)
        }
      }
    }
  }

  private struct ScrollFallbackHost: View {
    let axes: Axis.Set
    let pinnedTop: CGFloat
    let state: ScrollFadeState

    var body: some View {
      // oxlint-disable-next-line visor/comments -- SwiftUI Table on macOS does not report onScrollGeometryChange
      if !state.native {
        ScrollViewFallback(axes: axes, pinnedTop: pinnedTop) { next in
          if state.reach != next { state.reach = next }
        }
      }
    }
  }

  private struct ScrollFadeMask: View {
    let axes: Axis.Set
    let state: ScrollFadeState

    var body: some View {
      let reach = state.reach
      let fadesVertical = axes.contains(.vertical) && (reach.top > 0 || reach.bottom > 0)
      let fadesHorizontal = axes.contains(.horizontal) && (reach.leading > 0 || reach.trailing > 0)

      if fadesVertical && fadesHorizontal {
        verticalMask(reach).mask { horizontalMask(reach) }
      } else if fadesVertical {
        verticalMask(reach)
      } else if fadesHorizontal {
        horizontalMask(reach)
      } else {
        Color.black
      }
    }

    private func verticalMask(_ reach: ScrollFadeReach) -> some View {
      VStack(spacing: 0) {
        if reach.topInset > 0 { Color.black.frame(height: reach.topInset) }

        if reach.top > 0 {
          LinearGradient(colors: [.clear, .black], startPoint: .top, endPoint: .bottom).frame(height: reach.top)
        }

        Color.black

        if reach.bottom > 0 {
          LinearGradient(colors: [.black, .clear], startPoint: .top, endPoint: .bottom).frame(height: reach.bottom)
        }
      }
    }

    private func horizontalMask(_ reach: ScrollFadeReach) -> some View {
      HStack(spacing: 0) {
        if reach.leading > 0 {
          LinearGradient(colors: [.clear, .black], startPoint: .leading, endPoint: .trailing)
            .frame(width: reach.leading)
        }

        Color.black

        if reach.trailing > 0 {
          LinearGradient(colors: [.black, .clear], startPoint: .leading, endPoint: .trailing)
            .frame(width: reach.trailing)
        }
      }
    }
  }

  struct ScrollFadeReach: Equatable {
    var top: CGFloat = 0
    var bottom: CGFloat = 0
    var leading: CGFloat = 0
    var trailing: CGFloat = 0
    var topInset: CGFloat = 0

    init() {}

    init(_ geometry: ScrollGeometry, axes: Axis.Set, topInset: CGFloat = 0) {
      if axes.contains(.vertical) {
        let topPast = geometry.contentOffset.y + geometry.contentInsets.top
        // oxlint-disable-next-line visor/comments -- containerSize leaves the insets out, so the arrow of a popover isn't more to scroll to
        let bottomPast = geometry.contentSize.height - geometry.containerSize.height - topPast

        self.topInset = topInset
        top = Self.fade(topPast)
        bottom = Self.fade(bottomPast)
      }

      if axes.contains(.horizontal) {
        let leadingPast = geometry.contentOffset.x + geometry.contentInsets.leading
        let trailingPast = geometry.contentSize.width - geometry.containerSize.width - leadingPast

        leading = Self.fade(leadingPast)
        trailing = Self.fade(trailingPast)
      }
    }

    static func fade(_ past: CGFloat) -> CGFloat {
      past > 0.5 ? min(past, Space.lg).rounded() : 0
    }
  }

  private struct ScrollViewFallback: NSViewRepresentable {
    let axes: Axis.Set
    let pinnedTop: CGFloat
    let onChange: (ScrollFadeReach) -> Void

    func makeNSView(context: Context) -> ScrollViewFallbackView {
      ScrollViewFallbackView(axes: axes, pinnedTop: pinnedTop, onChange: onChange)
    }

    func updateNSView(_ view: ScrollViewFallbackView, context: Context) {
      view.axes = axes
      view.pinnedTop = pinnedTop
      view.onChange = onChange
      view.attachIfNeeded()
      view.sync()
    }
  }

  private final class ScrollViewFallbackView: NSView {
    var axes: Axis.Set
    var pinnedTop: CGFloat
    var onChange: (ScrollFadeReach) -> Void
    private weak var scroller: NSScrollView?
    private weak var observedDocument: NSView?
    private var lastReach = ScrollFadeReach()
    private var retry: Task<Void, Never>?

    init(axes: Axis.Set, pinnedTop: CGFloat, onChange: @escaping (ScrollFadeReach) -> Void) {
      self.axes = axes
      self.pinnedTop = pinnedTop
      self.onChange = onChange
      super.init(frame: .zero)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    override func hitTest(_ point: NSPoint) -> NSView? { nil }

    override func viewDidMoveToWindow() {
      super.viewDidMoveToWindow()

      if window != nil {
        scheduleAttach()
      } else {
        retry?.cancel()
        detach()
      }
    }

    override func layout() {
      super.layout()
      attachIfNeeded()
      sync()
    }

    private func scheduleAttach() {
      retry?.cancel()
      retry = Task { @MainActor [weak self] in
        for delay in [0, 50, 200, 500] {
          if delay > 0 { try? await Task.sleep(for: .milliseconds(delay)) }

          guard !Task.isCancelled, let self else { return }

          attachIfNeeded()
          sync()
          if scroller != nil { return }
        }
      }
    }

    func attachIfNeeded() {
      if let scroller, scroller.window === window, scroller.documentView === observedDocument { return }

      detach()

      guard let root = window?.contentView else { return }

      let mine = convert(bounds, to: nil)

      guard mine.width > 10, mine.height > 10, let found = findExactScrollView(in: root, matching: mine) else {
        return
      }

      scroller = found
      observedDocument = found.documentView
      found.contentView.postsBoundsChangedNotifications = true
      found.contentView.postsFrameChangedNotifications = true
      observedDocument?.postsFrameChangedNotifications = true

      let center = NotificationCenter.default

      center.addObserver(
        self, selector: #selector(sync), name: NSView.boundsDidChangeNotification, object: found.contentView)
      center.addObserver(
        self, selector: #selector(sync), name: NSView.frameDidChangeNotification, object: found.contentView)

      if let observedDocument {
        center.addObserver(
          self, selector: #selector(sync), name: NSView.frameDidChangeNotification, object: observedDocument)
      }
    }

    private func detach() {
      NotificationCenter.default.removeObserver(self)
      scroller = nil
      observedDocument = nil
    }

    @objc func sync() {
      guard let scroller, let document = scroller.documentView else { return }

      let clip = scroller.contentView
      let insets = scroller.contentInsets
      var reach = ScrollFadeReach()

      if axes.contains(.vertical) {
        let topPast =
          document.isFlipped
          ? clip.bounds.origin.y + insets.top
          : document.frame.height + insets.top - clip.bounds.height - clip.bounds.origin.y
        let bottomPast =
          document.isFlipped
          ? document.frame.height + insets.bottom - clip.bounds.height - clip.bounds.origin.y
          : clip.bounds.origin.y + insets.bottom
        var inset = pinnedTop

        if let header = (document as? NSTableView)?.headerView, !header.isHidden {
          let rect = convert(header.bounds, from: header)
          let headerBottom = isFlipped ? rect.maxY : bounds.height - rect.minY

          inset = max(inset, headerBottom.rounded())
        }

        reach.topInset = inset
        reach.top = ScrollFadeReach.fade(topPast)
        reach.bottom = ScrollFadeReach.fade(bottomPast)
      }

      if axes.contains(.horizontal) {
        let leadingPast = clip.bounds.origin.x + insets.left
        let trailingPast = document.frame.width + insets.right - clip.bounds.width - clip.bounds.origin.x

        reach.leading = ScrollFadeReach.fade(leadingPast)
        reach.trailing = ScrollFadeReach.fade(trailingPast)
      }

      guard reach != lastReach else { return }

      lastReach = reach
      Task { @MainActor [weak self] in
        self?.onChange(reach)
      }
    }

    private func findExactScrollView(in view: NSView, matching target: CGRect) -> NSScrollView? {
      if let scroller = view as? NSScrollView {
        let frame = scroller.convert(scroller.bounds, to: nil)

        if abs(frame.width - target.width) < 4, abs(frame.height - target.height) < 4,
          abs(frame.midX - target.midX) < 4, abs(frame.midY - target.midY) < 4
        {
          return scroller
        }
      }

      for child in view.subviews {
        if let found = findExactScrollView(in: child, matching: target) { return found }
      }

      return nil
    }
  }

  #if DEBUG
    extension View {
      @ViewBuilder
      func debugScrollOffset(axes: Axis.Set = .vertical) -> some View {
        if axes.contains(.vertical), let target = DebugScrollOffset.target {
          modifier(DebugScrollModifier(target: target))
        } else {
          self
        }
      }
    }

    enum DebugScrollOffset {
      // oxlint-disable-next-line visor/comments -- -scrollOffset is passed by the screenshot capture scripts
      static var target: String? { UserDefaults.standard.string(forKey: "scrollOffset") }
    }

    private struct DebugScrollModifier: ViewModifier {
      let target: String
      @State private var position = ScrollPosition()

      func body(content: Content) -> some View {
        content
          .scrollPosition($position)
          .background { DebugScrollProbe(target: target) }
          .task(id: target) {
            for delay in [300, 600, 1000, 1600] {
              try? await Task.sleep(for: .milliseconds(delay))

              guard !Task.isCancelled else { return }

              if target == "bottom" {
                position.scrollTo(edge: .bottom)
              } else if let y = Double(target) {
                position.scrollTo(y: y)
              }
            }
          }
      }
    }

    private struct DebugScrollProbe: NSViewRepresentable {
      let target: String

      func makeNSView(context: Context) -> DebugScrollProbeView { DebugScrollProbeView(target: target) }

      func updateNSView(_ view: DebugScrollProbeView, context: Context) {
        view.target = target
        view.schedule()
      }
    }

    private final class DebugScrollProbeView: NSView {
      var target: String
      private var task: Task<Void, Never>?

      init(target: String) {
        self.target = target
        super.init(frame: .zero)
      }

      @available(*, unavailable)
      required init?(coder: NSCoder) { nil }

      override func hitTest(_ point: NSPoint) -> NSView? { nil }

      override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()

        if window != nil { schedule() } else { task?.cancel() }
      }

      func schedule() {
        task?.cancel()
        task = Task { [weak self] in
          for delay in [300, 600, 1000, 1600] {
            try? await Task.sleep(for: .milliseconds(delay))

            guard !Task.isCancelled, let self else { return }

            apply()
          }
        }
      }

      private func apply() {
        guard let window, let root = window.contentView else { return }

        let mine = convert(bounds, to: nil)

        guard mine.width > 10, mine.height > 10, let scroller = findScrollView(in: root, matching: mine),
          let document = scroller.documentView
        else { return }

        let clip = scroller.contentView
        let insets = scroller.contentInsets
        let maxScroll = document.frame.height + insets.top + insets.bottom - clip.bounds.height

        guard maxScroll > 1 else { return }

        let want = target == "bottom" ? maxScroll : min(max(CGFloat(Double(target) ?? 0), 0), maxScroll)
        let y =
          document.isFlipped
          ? -insets.top + want
          : document.frame.height + insets.top - clip.bounds.height - want

        guard abs(clip.bounds.origin.y - y) > 0.5 else { return }

        clip.scroll(to: CGPoint(x: clip.bounds.origin.x, y: y))
        scroller.reflectScrolledClipView(clip)
      }

      private func findScrollView(in view: NSView, matching target: CGRect) -> NSScrollView? {
        let center = CGPoint(x: target.midX, y: target.midY)
        var best: (scroller: NSScrollView, area: CGFloat)?

        collectScrollViews(in: view) { scroller in
          guard let document = scroller.documentView else { return }

          let frame = scroller.convert(scroller.bounds, to: nil)

          guard frame.contains(center), document.frame.height > scroller.contentView.bounds.height + 1 else { return }

          let area = frame.width * frame.height

          if best.map({ area < $0.area }) ?? true { best = (scroller, area) }
        }

        return best?.scroller
      }

      private func collectScrollViews(in view: NSView, visit: (NSScrollView) -> Void) {
        if let scroller = view as? NSScrollView { visit(scroller) }

        for child in view.subviews { collectScrollViews(in: child, visit: visit) }
      }
    }
  #else
    extension View {
      fileprivate func debugScrollOffset(axes: Axis.Set) -> some View { self }
    }
  #endif
#endif
