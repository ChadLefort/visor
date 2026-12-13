import SwiftUI
import UIKit
import VisorKit

extension View {
  func ringRefreshable(_ action: @escaping @MainActor () async -> Void) -> some View {
    modifier(RingRefresh(action: action))
  }
}

struct RingRefresh: ViewModifier {
  let action: @MainActor () async -> Void
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var top: CGFloat = 0
  @State private var pull: CGFloat = 0
  @State private var refreshing = false

  private let rules = PullRefreshRules.shared

  private struct Edge: Equatable {
    let top: CGFloat
    let offset: CGFloat
  }

  // oxlint-disable-next-line visor/comments -- SwiftUI's refresh control reads the UIKit appearance proxy
  // SwiftUI's .refreshable draws a UIRefreshControl that takes its tint from the appearance proxy, so a clear
  // tint hides the spinner while keeping its pull, its trigger and its haptic.
  static func hideSystemSpinner() {
    UIRefreshControl.appearance().tintColor = .clear
  }

  func body(content: Content) -> some View {
    content
      .onScrollGeometryChange(for: Edge.self) {
        Edge(top: $0.contentInsets.top, offset: min($0.contentOffset.y, 0))
      } action: {
        // oxlint-disable-next-line visor/comments -- UIRefreshControl grows the scroll view's inset while refreshing
        // The refresh control adds its own height to the top inset while it runs, so the gap is measured from
        // the inset it had at rest.
        if !refreshing { top = $1.top }

        pull = min(max(0, -($1.offset + top)), rules.reach).rounded()
      }
      .refreshable { @MainActor in
        refreshing = true
        defer { refreshing = false }
        await action()
      }
      .overlay(alignment: .top) {
        peek
          .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
          .ignoresSafeArea(edges: .top)
          .allowsHitTesting(false)
      }
  }

  @ViewBuilder private var peek: some View {
    if pull > 0 || refreshing {
      let size = rules.size
      let fit = refreshing ? 1 : min(1, pull / rules.appear)

      LoadingRing(size: .pull, progress: refreshing ? nil : pull / rules.trigger)
        .scaleEffect(fit)
        .offset(y: top + (still ? rules.stillTop : (pull - size) / 2))
        .opacity(fit)
    }
  }
}
