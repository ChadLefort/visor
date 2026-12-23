import SwiftUI

#if os(macOS)
  extension View {
    func rowActions<Actions: View>(@ViewBuilder _ actions: @escaping () -> Actions) -> some View {
      itemActions(actions)
    }
  }
#else
  extension View {
    func rowActions<Actions: View>(@ViewBuilder _ actions: @escaping () -> Actions) -> some View {
      contextMenu(menuItems: actions)
    }
  }
#endif
