import SwiftUI
import VisorKit

#if canImport(UIKit)
  import UIKit
#elseif canImport(AppKit)
  import AppKit
#endif

extension View {
  func ringRefreshable(_ action: @escaping @MainActor () async -> Void) -> some View {
    modifier(RingRefresh(action: action))
  }
}

struct PullRefreshState: Equatable {
  var top: CGFloat = 0
  var pull: CGFloat = 0
  var dragging = false
  var armed = false
  var refreshing = false

  mutating func edgeChanged(top inset: CGFloat, offset: CGFloat, rules: PullRefreshRules = .shared) -> Bool {
    if !refreshing { top = inset }

    pull = min(max(0, -(offset + top)), rules.reach).rounded()

    guard dragging, !refreshing else { return false }

    let reached = pull >= rules.trigger
    let justArmed = reached && !armed
    armed = reached

    return justArmed
  }

  mutating func phaseChanged(interacting: Bool) -> Bool {
    let released = dragging && !interacting
    dragging = interacting

    guard released else { return false }

    let shouldRefresh = armed && !refreshing
    armed = false

    if shouldRefresh { refreshing = true }

    return shouldRefresh
  }

  mutating func beginRefresh() -> Bool {
    guard !refreshing else { return false }

    armed = false
    refreshing = true

    return true
  }

  mutating func endRefresh() {
    refreshing = false
    armed = false
  }

  func ringOffset(still: Bool, rules: PullRefreshRules = .shared) -> CGFloat {
    let gap = refreshing ? max(pull, rules.appear) : pull

    return top + (still ? rules.stillTop : (gap - rules.size) / 2)
  }

  func ringFit(rules: PullRefreshRules = .shared) -> Double {
    refreshing ? 1 : min(1, pull / rules.appear)
  }

  func ringProgress(rules: PullRefreshRules = .shared) -> Double? {
    refreshing ? nil : pull / rules.trigger
  }
}

struct RingRefresh: ViewModifier {
  let action: @MainActor () async -> Void
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var state = PullRefreshState()

  private let rules = PullRefreshRules.shared

  private struct Edge: Equatable {
    let top: CGFloat
    let offset: CGFloat
  }

  #if canImport(UIKit)
    // oxlint-disable-next-line visor/comments -- SwiftUI's refresh control reads the UIKit appearance proxy
    // SwiftUI's .refreshable draws a UIRefreshControl that takes its tint from the appearance proxy, so a clear
    // tint hides the spinner while keeping its pull, its trigger and its haptic.
    static func hideSystemSpinner() {
      UIRefreshControl.appearance().tintColor = .clear
    }
  #endif

  func body(content: Content) -> some View {
    #if os(macOS)
      content
        .scrollBounceBehavior(.always, axes: .vertical)
        .safeAreaPadding(.top, state.refreshing ? rules.appear : 0)
        .animation(still ? nil : .snappy(duration: 0.2), value: state.refreshing)
        .background(MacElasticScroll())
        .onScrollGeometryChange(for: Edge.self) {
          Edge(top: $0.contentInsets.top, offset: min($0.contentOffset.y, 0))
        } action: { _, edge in
          if state.edgeChanged(top: edge.top, offset: edge.offset, rules: rules) {
            NSHapticFeedbackManager.defaultPerformer.perform(.alignment, performanceTime: .now)
          }
        }
        .onScrollPhaseChange { _, phase in
          if state.phaseChanged(interacting: phase == .interacting) { runRefresh() }
        }
        .background {
          Button("Reload") { startRefresh() }
            .keyboardShortcut("r", modifiers: .command)
            .hidden()
        }
        .overlay(alignment: .top) {
          peek
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            .ignoresSafeArea(edges: .top)
            .allowsHitTesting(false)
        }
    #else
      content
        .onScrollGeometryChange(for: Edge.self) {
          Edge(top: $0.contentInsets.top, offset: min($0.contentOffset.y, 0))
        } action: { _, edge in
          // oxlint-disable-next-line visor/comments -- UIRefreshControl grows the scroll view's inset while refreshing
          // The refresh control adds its own height to the top inset while it runs, so the gap is measured from
          // the inset it had at rest.
          _ = state.edgeChanged(top: edge.top, offset: edge.offset, rules: rules)
        }
        .refreshable { @MainActor in
          _ = state.beginRefresh()
          defer { state.endRefresh() }
          await action()
        }
        .overlay(alignment: .top) {
          peek
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            .ignoresSafeArea(edges: .top)
            .allowsHitTesting(false)
        }
    #endif
  }

  #if os(macOS)
    private func startRefresh() {
      guard state.beginRefresh() else { return }

      runRefresh()
    }

    private func runRefresh() {
      Task {
        defer { state.endRefresh() }
        await action()
      }
    }
  #endif

  @ViewBuilder private var peek: some View {
    if state.pull > 0 || state.refreshing {
      let fit = state.ringFit(rules: rules)

      LoadingRing(size: .pull, progress: state.ringProgress(rules: rules))
        .scaleEffect(fit)
        .offset(y: state.ringOffset(still: still, rules: rules))
        .opacity(fit)
    }
  }
}

#if os(macOS)
  // oxlint-disable-next-line visor/comments -- AppKit defaults verticalScrollElasticity to .automatic which blocks overscroll on short lists
  // Short macOS lists won't elastic-overscroll unless their backing NSScrollView allows it.
  private struct MacElasticScroll: NSViewRepresentable {
    func makeNSView(context: Context) -> Probe { Probe() }

    func updateNSView(_ view: Probe, context: Context) { view.allowElastic() }

    final class Probe: NSView {
      override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        allowElastic()
      }

      override func layout() {
        super.layout()
        allowElastic()
      }

      func allowElastic() {
        guard let root = window?.contentView else { return }

        let mine = convert(bounds, to: nil)

        guard !mine.isEmpty else { return }

        var best: (view: NSScrollView, area: CGFloat)?

        Self.collect(in: root, inside: mine, best: &best)
        best?.view.verticalScrollElasticity = .allowed
      }

      private static func collect(
        in view: NSView, inside mine: CGRect, best: inout (view: NSScrollView, area: CGFloat)?
      ) {
        if let scroll = view as? NSScrollView, !scroll.isHiddenOrHasHiddenAncestor {
          let box = scroll.convert(scroll.bounds, to: nil)
          let area = box.width * box.height

          if !box.isEmpty, mine.contains(CGPoint(x: box.midX, y: box.midY)), best.map({ area > $0.area }) ?? true {
            best = (scroll, area)
          }
        }

        for child in view.subviews { Self.collect(in: child, inside: mine, best: &best) }
      }
    }
  }
#endif
