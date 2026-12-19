import SwiftUI

extension View {
  func rowActions<Actions: View>(@ViewBuilder _ actions: @escaping () -> Actions) -> some View {
    contextMenu(menuItems: actions)
  }
}
