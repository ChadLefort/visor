#if os(macOS)
  import AppKit
  import SwiftUI

  enum DeskMotion {
    static let fast = 0.12
    static let base = 0.18
    static let slow = 0.26
    static let panelDuration = 0.22

    static func easeOut(_ duration: Double) -> Animation { .timingCurve(0.22, 1, 0.36, 1, duration: duration) }

    static func easeIn(_ duration: Double) -> Animation { .timingCurve(0.55, 0, 1, 0.45, duration: duration) }

    static func settle(_ duration: Double) -> Animation { .timingCurve(0.32, 1.25, 0.6, 1, duration: duration) }

    static let hover = easeOut(fast)
    static let enter = easeOut(base)
    static let panelCurve = UnitCurve.bezier(
      startControlPoint: UnitPoint(x: 0.2, y: 0), endControlPoint: UnitPoint(x: 0, y: 1))
    static let panel = Animation.timingCurve(panelCurve, duration: panelDuration)
    static let drawerDuration = 0.3
    static let easeOutTiming = CAMediaTimingFunction(controlPoints: 0.22, 1, 0.36, 1)
    static let fade = easeOut(base)

    static func panel(still: Bool = still) -> Animation { still ? fade : panel }

    static func slide(from edge: Edge, still: Bool = still) -> AnyTransition {
      still ? .opacity : .move(edge: edge).combined(with: .opacity)
    }

    static func sheet(from edge: Edge, still: Bool = still) -> AnyTransition {
      still
        ? .opacity.animation(fade)
        : .asymmetric(
          insertion: .move(edge: edge).animation(easeOut(slow)), removal: .move(edge: edge).animation(easeIn(base)))
    }

    static func palette(still: Bool = still) -> AnyTransition {
      still
        ? .opacity.animation(fade)
        : .asymmetric(
          insertion: .opacity.combined(with: .scale(scale: 0.96, anchor: .top)).combined(with: .offset(y: -16))
            .animation(settle(slow)),
          removal: .opacity.combined(with: .scale(scale: 0.98, anchor: .top)).combined(with: .offset(y: -8))
            .animation(easeIn(fast)))
    }

    static func dialog(still: Bool = still) -> AnyTransition {
      let moved = AnyTransition.opacity.combined(with: .scale(scale: 0.98)).combined(with: .offset(y: 8))

      return still
        ? .opacity.animation(fade)
        : .asymmetric(insertion: moved.animation(easeOut(base)), removal: moved.animation(easeIn(fast)))
    }

    static let scrim = AnyTransition.opacity.animation(fade)

    // oxlint-disable-next-line visor/comments -- SwiftUI accessibilityReduceMotion is only readable inside a view
    /// Reduce Motion, for changes made outside a view, which has `accessibilityReduceMotion` instead.
    static var still: Bool { NSWorkspace.shared.accessibilityDisplayShouldReduceMotion }

    // oxlint-disable-next-line visor/comments -- SwiftUI split view swaps detail pages without a transition
    /// The window's split view swaps pages without a transition.
    struct PageArrival: ViewModifier {
      @Environment(\.accessibilityReduceMotion) private var still
      @State private var arrived = false

      func body(content: Content) -> some View {
        content
          .opacity(arrived || still ? 1 : 0)
          .offset(y: arrived || still ? 0 : 4)
          .onAppear { withAnimation(DeskMotion.enter) { arrived = true } }
      }
    }

    static func panel(_ change: () -> Void) { withAnimation(panel(still: still), change) }
  }
#endif
