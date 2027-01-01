import SwiftUI

struct MenuGroup<Items: View, Name: View>: View {
  var note: String?
  @ViewBuilder let items: Items
  @ViewBuilder let name: Name
  #if os(macOS)
    @Environment(\.openMenu) private var openMenu
    @State private var open = false
  #endif

  var body: some View {
    #if os(macOS)
      if openMenu == nil {
        menu
      } else {
        Button {
          DeskMotion.panel { open.toggle() }
        } label: {
          name
        }
        .environment(\.menuRowMark, .unfolds(open))
        .accessibilityValue(open ? "Expanded" : "Collapsed")

        if open {
          if let note { PopoverNote(note) }

          items.environment(\.menuRowInset, Space.md)
        }
      }
    #else
      menu
    #endif
  }

  private var menu: some View {
    Menu {
      if let note {
        Section(note) { items }
      } else {
        items
      }
    } label: {
      name
    }
  }
}
