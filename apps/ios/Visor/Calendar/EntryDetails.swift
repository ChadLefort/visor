import SwiftUI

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
      modifier(InPlaceEditor(presented: isPresented.wrappedValue, editor: editor))
    #endif
  }
}

#if !canImport(UIKit)
  private struct InPlaceEditor<Editor: View>: ViewModifier {
    let presented: Bool
    let editor: () -> Editor

    func body(content: Content) -> some View {
      if presented { editor().failureAlert() } else { content }
    }
  }

  private struct EntryDrawer<Item: Identifiable, Details: View>: ViewModifier {
    @Environment(DrawerWidths.self) private var drawers
    @Binding var item: Item?
    let details: (Item) -> Details

    func body(content: Content) -> some View {
      content
        .overlay(alignment: .topTrailing) {
          if let item {
            let shape = RoundedRectangle(cornerRadius: Space.cardRadius, style: .continuous)

            details(item)
              .id(item.id)
              .frame(width: drawers.details.opening)
              .background(Palette.panel, in: shape)
              .overlay { shape.strokeBorder(Palette.text.opacity(0.10)) }
              .clipShape(shape)
              .padding(Space.floatInset)
              .onExitCommand { self.item = nil }
              .transition(.move(edge: .trailing).combined(with: .opacity))
          }
        }
        .animation(.snappy, value: item?.id)
    }
  }
#endif
