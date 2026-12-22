import SwiftUI

// oxlint-disable-next-line visor/comments -- iOS puts glass behind bar buttons, and always behind its own back button
// iOS draws its bars and their buttons as glass whatever the app's own controls do. On Solid the iPhone's bars
// are flat: no glass behind the buttons, an opaque fill behind the bar, and a back button of Visor's own, since
// the system's keeps its glass. The Mac's toolbar belongs to its window, so nothing here changes it.
extension View {
  func barItems<Items: ToolbarContent>(@ToolbarContentBuilder _ items: () -> Items) -> some View {
    #if os(iOS)
      modifier(BarItems(items: items()))
    #else
      toolbar(content: items)
    #endif
  }

  func pushedPage() -> some View {
    #if os(iOS)
      modifier(PushedPage())
    #else
      toolbarTitleDisplayMode(.inline)
    #endif
  }

  // oxlint-disable-next-line visor/comments -- iOS draws a sheet that doesn't fill the screen as glass
  /// iOS draws a sheet that doesn't fill the screen as glass, which Solid fills in.
  func solidSheet() -> some View {
    #if os(iOS)
      modifier(SolidSheet())
    #else
      self
    #endif
  }

  func hidesBack(_ hidden: Bool) -> some View {
    #if os(iOS)
      preference(key: HidesBack.self, value: hidden)
    #else
      navigationBarBackButtonHidden(hidden)
    #endif
  }
}

#if os(iOS)
  extension View {
    func tabPage() -> some View { modifier(TabPage()) }

    func clearBar() -> some View { modifier(ClearBar()) }
  }

  private struct BarItems<Items: ToolbarContent>: ViewModifier {
    let items: Items
    @Environment(\.accessibilityReduceTransparency) private var plain

    func body(content: Content) -> some View {
      let solid = GlassLook.shared.level.drawn(plain: plain) == .solid

      content
        .toolbar {
          if solid { items.sharedBackgroundVisibility(.hidden) } else { items }
        }
        .modifier(BarFill(solid: solid))
    }
  }

  private struct BarFill: ViewModifier {
    let solid: Bool

    // oxlint-disable-next-line visor/comments -- SwiftUI rebuilds a page, losing its state, when an if wraps it
    // An if around the page itself would have SwiftUI rebuild it, and lose its state, when the level changes.
    func body(content: Content) -> some View {
      content.background {
        if solid {
          Color.clear
            .toolbarBackground(Palette.bg, for: .navigationBar, .bottomBar)
            .toolbarBackgroundVisibility(.visible, for: .navigationBar, .bottomBar)
        }
      }
    }
  }

  private struct SolidSheet: ViewModifier {
    @Environment(\.accessibilityReduceTransparency) private var plain

    func body(content: Content) -> some View {
      content.background {
        if GlassLook.shared.level.drawn(plain: plain) == .solid {
          Color.clear.presentationBackground(Palette.bg)
        }
      }
    }
  }

  private struct ClearBar: ViewModifier {
    @Environment(\.accessibilityReduceTransparency) private var plain

    func body(content: Content) -> some View {
      let solid = GlassLook.shared.level.drawn(plain: plain) == .solid

      content.toolbarBackgroundVisibility(solid ? .visible : .hidden, for: .navigationBar)
    }
  }

  private struct HidesBack: PreferenceKey {
    static let defaultValue = false

    static func reduce(value: inout Bool, nextValue: () -> Bool) { value = value || nextValue() }
  }

  private struct PushedPage: ViewModifier {
    @Environment(\.accessibilityReduceTransparency) private var plain
    @Environment(\.dismiss) private var dismiss
    @State private var hidden = false

    func body(content: Content) -> some View {
      let solid = GlassLook.shared.level.drawn(plain: plain) == .solid

      content
        .onPreferenceChange(HidesBack.self) { hidden = $0 }
        .toolbarTitleDisplayMode(.inline)
        .navigationBarBackButtonHidden(solid || hidden)
        .toolbar {
          if solid && !hidden {
            ToolbarItem(placement: .topBarLeading) {
              Button("Back", systemImage: "chevron.backward") { dismiss() }
            }
            .sharedBackgroundVisibility(.hidden)
          }
        }
        .modifier(BarFill(solid: solid))
        .background { SwipesBack(on: solid && !hidden) }
        .tabPage()
    }
  }

  private struct TabPage: ViewModifier {
    @Environment(\.accessibilityReduceTransparency) private var plain

    func body(content: Content) -> some View {
      let solid = GlassLook.shared.level.drawn(plain: plain) == .solid

      content.background { TabBarFill(color: solid ? UIColor(Palette.panelDark) : nil) }
    }
  }

  // oxlint-disable-next-line visor/comments -- UINavigationController refuses its swipe while the back button is hidden
  /// iOS turns the swipe back off along with its back button, so a page with Visor's own answers for it.
  private struct SwipesBack: UIViewRepresentable {
    let on: Bool

    func makeUIView(context: Context) -> Page { Page() }

    func updateUIView(_ view: Page, context: Context) {
      view.on = on
      view.offer()
    }

    final class Page: UIView {
      var on = false

      override func didMoveToWindow() {
        super.didMoveToWindow()
        offer()
      }

      func offer() {
        let controllers = sequence(first: self as UIResponder, next: \.next).compactMap { $0 as? UIViewController }

        guard let page = controllers.first(where: { $0.parent is UINavigationController }),
          let navigation = page.navigationController
        else { return }

        for swipe in [navigation.interactivePopGestureRecognizer, navigation.interactiveContentPopGestureRecognizer] {
          if let swipe { SwipeAnswer.offer(page, on, to: swipe, of: navigation) }
        }
      }
    }
  }

  // oxlint-disable-next-line visor/comments -- UIKit's private delegate method refuses the touch before the public ones run
  /// Stands in front of the system's delegate for one swipe and passes everything on but the question it refuses
  /// while its back button is hidden, before it asks anything a page could answer. Pages that hide their way back
  /// on purpose are refused here instead.
  private final class SwipeAnswer: NSObject, UIGestureRecognizerDelegate {
    private static let all = NSMapTable<UIGestureRecognizer, SwipeAnswer>.weakToStrongObjects()
    nonisolated private static let refusal = NSSelectorFromString("_gestureRecognizer:shouldReceiveEvent:")

    private weak var navigation: UINavigationController?
    nonisolated(unsafe) private weak var system: (any UIGestureRecognizerDelegate)?
    private let offering = NSHashTable<UIViewController>.weakObjects()

    static func offer(
      _ page: UIViewController, _ on: Bool, to swipe: UIGestureRecognizer, of navigation: UINavigationController
    ) {
      guard on else {
        all.object(forKey: swipe)?.offering.remove(page)
        return
      }

      let answer = all.object(forKey: swipe) ?? SwipeAnswer()

      all.setObject(answer, forKey: swipe)
      answer.navigation = navigation
      answer.offering.add(page)

      if swipe.delegate !== answer {
        answer.system = swipe.delegate
        swipe.delegate = answer
      }
    }

    private var leaves: Bool {
      guard let navigation, navigation.viewControllers.count > 1, let page = navigation.topViewController else {
        return false
      }

      return offering.contains(page) || !page.navigationItem.hidesBackButton
    }

    func gestureRecognizer(_ swipe: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
      leaves && system?.gestureRecognizer?(swipe, shouldReceive: touch) ?? true
    }

    func gestureRecognizerShouldBegin(_ swipe: UIGestureRecognizer) -> Bool {
      leaves && system?.gestureRecognizerShouldBegin?(swipe) ?? true
    }

    nonisolated override func responds(to selector: Selector!) -> Bool {
      selector != Self.refusal && (super.responds(to: selector) || system?.responds(to: selector) == true)
    }

    nonisolated override func forwardingTarget(for selector: Selector!) -> Any? { system }
  }

  // oxlint-disable-next-line visor/comments -- only UIKit's isTranslucent takes the glass off a tab bar
  /// SwiftUI can't take the glass off the tab bar, but UIKit draws one that isn't translucent flat.
  private struct TabBarFill: UIViewRepresentable {
    let color: UIColor?

    func makeUIView(context: Context) -> Filler { Filler() }

    func updateUIView(_ view: Filler, context: Context) {
      view.color = color
      view.fill()
    }

    final class Filler: UIView {
      var color: UIColor?

      override func didMoveToWindow() {
        super.didMoveToWindow()
        fill()
      }

      func fill() {
        for controller in sequence(first: self as UIResponder, next: \.next).compactMap({ $0 as? UIViewController }) {
          // oxlint-disable-next-line visor/comments -- UIKit ends a page above an opaque bar, and SwiftUI insets it again
          // Without this a page ends above an opaque tab bar and SwiftUI insets it by the bar's height once more.
          controller.extendedLayoutIncludesOpaqueBars = true

          guard let bar = (controller as? UITabBarController)?.tabBar else { continue }

          bar.isTranslucent = color == nil
          bar.backgroundColor = color
        }
      }
    }
  }
#endif
