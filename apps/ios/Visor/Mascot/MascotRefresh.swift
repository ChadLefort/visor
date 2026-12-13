import SwiftUI
import UIKit

extension View {
  func mascotRefreshable(_ action: @escaping @MainActor () async -> Void) -> some View {
    modifier(MascotRefresh(action: action))
  }
}

struct MascotRefresh: ViewModifier {
  let action: @MainActor () async -> Void
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var top: CGFloat = 0
  @State private var pull: CGFloat = 0
  @State private var refreshing = false

  private static let size: CGFloat = 44
  private static let trigger: CGFloat = 110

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
        Edge(top: $0.contentInsets.top, offset: $0.contentOffset.y)
      } action: {
        // oxlint-disable-next-line visor/comments -- UIRefreshControl grows the scroll view's inset while refreshing
        // The refresh control adds its own height to the top inset while it runs, so the gap is measured from
        // the inset it had at rest.
        if !refreshing { top = $1.top }

        pull = min(max(0, -($1.offset + top)), 240).rounded()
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
          .mask(alignment: .top) { Rectangle().frame(height: pull).padding(.top, top) }
          .allowsHitTesting(false)
      }
  }

  @ViewBuilder private var peek: some View {
    if pull > 0 || refreshing {
      let lit = still || refreshing || pull >= Self.trigger

      Group {
        if refreshing {
          ScanningMascot()
        } else {
          MascotMark(lit: lit, halo: lit ? 1 : 0)
        }
      }
      .frame(width: Self.size, height: Self.size)
      .padding(.top, top + (still ? 8 : (pull - Self.size) / 2))
      .opacity(min(1, pull / Self.size))
    }
  }
}
