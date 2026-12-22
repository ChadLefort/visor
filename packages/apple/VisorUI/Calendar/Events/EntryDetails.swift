import SwiftUI
import VisorKit

extension View {
  func entryDetails<Item: Identifiable, Details: View>(
    item: Binding<Item?>, detents: @escaping (Item) -> Set<PresentationDetent>,
    @ViewBuilder details: @escaping (Item) -> Details
  ) -> some View {
    #if canImport(UIKit)
      sheet(item: item) { details($0).drawer(detents($0)) }
    #else
      modifier(EntryDrawer(item: item, details: details))
    #endif
  }

  func entryEditor<Editor: View>(isPresented: Binding<Bool>, @ViewBuilder editor: @escaping () -> Editor) -> some View {
    #if canImport(UIKit)
      sheet(isPresented: isPresented) { editor().drawer([.large]).failureAlert() }
    #else
      modifier(InPlaceEditor(presented: isPresented, editor: editor))
    #endif
  }
}

#if !canImport(UIKit)
  private struct InPlaceEditor<Editor: View>: ViewModifier {
    @Binding var presented: Bool
    let editor: () -> Editor

    func body(content: Content) -> some View {
      if presented {
        editor().failureAlert().environment(\.closeDrawer, CloseDrawer(id: "editor") { presented = false })
      } else {
        content
      }
    }
  }

  private struct EntryDrawer<Item: Identifiable, Details: View>: ViewModifier {
    @Environment(DrawerWidths.self) private var drawers
    @Environment(\.accessibilityReduceMotion) private var still
    @Binding var item: Item?
    let details: (Item) -> Details
    @State private var space: CGFloat = 0

    func body(content: Content) -> some View {
      let opening = drawers.details.opening + Space.floatInset * 2
      let beside = space - opening >= DesktopLayout.shared.conversationRoom

      content
        .padding(.trailing, item != nil && beside ? opening : 0)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .onGeometryChange(for: CGFloat.self) {
          $0.size.width
        } action: {
          space = $0
        }
        .overlay(alignment: .trailing) {
          if let item {
            details(item)
              .id(item.id)
              .environment(\.closeDrawer, CloseDrawer(id: "\(item.id)") { self.item = nil })
              .frame(width: min(drawers.details.opening, max(space - Space.floatInset * 2, 0)))
              .frame(maxHeight: .infinity, alignment: .top)
              .drawerSurface()
              .padding(Space.floatInset)
              .onExitCommand { self.item = nil }
              .transition(DeskMotion.sheet(from: .trailing, still: still))
          }
        }
        .animation(DeskMotion.fade, value: item?.id)
        .animation(DeskMotion.panel(), value: item == nil)
    }
  }
#endif
