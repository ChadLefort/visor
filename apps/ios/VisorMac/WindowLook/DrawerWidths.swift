import Foundation
import Observation
import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- NSSplitView autosaves widths keyed on view types
/// Each column is held at exactly its width, so AppKit's own split view memory, which it keys on the window's
/// view types, never sizes it.
@Observable
final class DrawerWidths {
  static let shared = DrawerWidths()

  @Observable
  final class Drawer {
    let limits: SidebarLimits.Side
    private(set) var opening: Double
    @ObservationIgnored private let key: String
    @ObservationIgnored private var dragStart: Double?

    fileprivate init(_ key: String, _ limits: SidebarLimits.Side) {
      let saved = UserDefaults.standard.object(forKey: key) == nil ? nil : UserDefaults.standard.double(forKey: key)

      self.key = key
      self.limits = limits
      opening = limits.clamp(saved ?? limits.default)
    }

    fileprivate func drag(from shown: Double, by distance: Double) {
      let start = dragStart ?? shown

      dragStart = start
      opening = limits.clamp((start + distance).rounded())
    }

    fileprivate func endDrag() {
      dragStart = nil
      save()
    }

    fileprivate func set(_ next: Double) {
      opening = limits.clamp(next)
      save()
    }

    fileprivate func shown(in space: Double, keeping room: Double) -> Double {
      max(limits.min, min(opening, space - room))
    }

    private func save() { UserDefaults.standard.set(opening, forKey: key) }
  }

  let navigation = Drawer("navigationWidth", SidebarLimits.shared.navigation)
  let details = Drawer("detailsWidth", SidebarLimits.shared.details)
  var window = Double.infinity
  fileprivate var folded: Double?
  // oxlint-disable-next-line visor/comments -- SwiftUI can show a new view before the old one disappears
  /// A count, since one page's drawer can appear before the page it replaces lets go of its own.
  fileprivate var openDetails = 0

  var detailsTaken: Double { openDetails > 0 ? shown(details) : 0 }

  var leastWindow: Double { navigation.limits.min + details.limits.min + DesktopLayout.shared.conversationRoom }

  private init() {}

  fileprivate func shown(_ drawer: Drawer) -> Double {
    if drawer === navigation, openDetails == 0 {
      return navigation.shown(in: window, keeping: DesktopLayout.shared.mainRoom)
    }

    let over = max((folded ?? navigation.opening) + details.opening + DesktopLayout.shared.conversationRoom - window, 0)
    let detailsShown = max(details.limits.min, details.opening - over)

    return drawer === details
      ? detailsShown
      : max(navigation.limits.min, navigation.opening - (over - (details.opening - detailsShown)))
  }
}

extension View {
  func navigationDrawer(_ drawer: DrawerWidths.Drawer, folded: Double?) -> some View {
    modifier(NavigationDrawer(drawer: drawer, folded: folded))
  }

  func detailsDrawer(_ drawer: DrawerWidths.Drawer) -> some View { modifier(DetailsDrawer(drawer: drawer)) }
}

private struct NavigationDrawer: ViewModifier {
  let drawer: DrawerWidths.Drawer
  let folded: Double?

  func body(content: Content) -> some View {
    let shown = DrawerWidths.shared.shown(drawer)

    content
      .navigationSplitViewColumnWidth(folded ?? shown)
      .onChange(of: folded, initial: true) { DrawerWidths.shared.folded = $1 }
      .overlay(alignment: .trailing) {
        if folded == nil {
          DrawerHandle(drawer: drawer, shown: shown, edge: .trailing)
            .padding(.trailing, Space.floatInset - DrawerHandle.width / 2)
        }
      }
  }
}

private struct DetailsDrawer: ViewModifier {
  let drawer: DrawerWidths.Drawer

  func body(content: Content) -> some View {
    let shown = DrawerWidths.shared.shown(drawer)

    content
      .padding(.top, Space.sm)
      .inspectorColumnWidth(shown)
      .overlay(alignment: .leading) { DrawerHandle(drawer: drawer, shown: shown, edge: .leading) }
      .onAppear { DrawerWidths.shared.openDetails += 1 }
      .onDisappear { DrawerWidths.shared.openDetails -= 1 }
  }
}

#if DEBUG
  extension DrawerWidths.Drawer {
    // oxlint-disable-next-line visor/comments -- called by the bench scripted drag
    /// The bench's scripted drag of the handle, `distance` from where it took hold.
    func benchDrag(from shown: Double, by distance: Double) { drag(from: shown, by: distance) }

    func benchEndDrag() { endDrag() }
  }
#endif

private struct DrawerHandle: View {
  static let width: CGFloat = 12
  let drawer: DrawerWidths.Drawer
  let shown: Double
  let edge: HorizontalEdge

  var body: some View {
    Color.clear
      .frame(width: Self.width)
      .contentShape(.rect)
      .pointerStyle(.columnResize)
      .gesture(
        DragGesture(minimumDistance: 1, coordinateSpace: .global)
          .onChanged {
            drawer.drag(from: shown, by: edge == .trailing ? $0.translation.width : -$0.translation.width)
          }
          .onEnded { _ in drawer.endDrag() }
      )
      .onTapGesture(count: 2) { drawer.set(drawer.limits.default) }
      .ignoresSafeArea()
      .accessibilityElement()
      .accessibilityLabel("Width")
      .accessibilityValue("\(Int(shown)) points")
      .accessibilityAdjustableAction { direction in
        drawer.set(shown + (direction == .increment ? 20 : -20))
      }
  }
}
