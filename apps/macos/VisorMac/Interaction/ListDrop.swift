import SwiftUI

extension View {
  func listDragItem(_ id: String) -> some View {
    itemProvider {
      let provider = NSItemProvider()

      provider.register(ReorderDrag(id: id))

      return provider
    }
  }

  func listDropTarget(_ drop: @escaping (String) -> Bool) -> some View {
    modifier(ListDropTarget(drop: drop))
  }
}

private struct ListDropTarget: ViewModifier {
  let drop: (String) -> Bool
  @State private var over = false

  func body(content: Content) -> some View {
    content
      .background(Palette.accentSoft.opacity(over ? 1 : 0), in: .rect(cornerRadius: Space.rowRadius))
      .overlay {
        RoundedRectangle(cornerRadius: Space.rowRadius).strokeBorder(Palette.accent, lineWidth: 1.5)
          .opacity(over ? 1 : 0)
      }
      .animation(DeskMotion.hover, value: over)
      .dropDestination(for: ReorderDrag.self) { items, _ in
        guard let id = items.first?.id, drop(id) else { return false }

        Haptics.alignment()

        return true
      } isTargeted: {
        over = $0
      }
  }
}
