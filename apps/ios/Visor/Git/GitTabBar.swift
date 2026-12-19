import SwiftUI

extension View {
  func hidesTabBar() -> some View { toolbar(.hidden, for: .tabBar) }

  func branchMenuLook() -> some View { self }
}
