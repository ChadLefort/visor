import SwiftUI

extension View {
  func sheetAction(_ title: String?, disabled: Bool, action: @escaping () -> Void) -> some View {
    #if canImport(UIKit)
      safeAreaInset(edge: .bottom) {
        if let title {
          Button(action: action) {
            Text(title).fontWeight(.semibold).frame(maxWidth: .infinity)
          }
          .glassButton(prominent: true)
          .foregroundStyle(Palette.onAccent)
          .controlSize(.large)
          .disabled(disabled)
          .padding(16)
        }
      }
    #else
      safeAreaInset(edge: .bottom, spacing: 0) {
        DrawerFooter {
          if let title {
            Button(title, action: action)
              .buttonStyle(BoardButtonStyle(prominent: true))
              .keyboardShortcut(.defaultAction)
              .disabled(disabled)
          }
        }
      }
    #endif
  }
}
