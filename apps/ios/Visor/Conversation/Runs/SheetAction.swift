import SwiftUI

extension View {
  func sheetAction(_ title: String?, disabled: Bool, action: @escaping () -> Void) -> some View {
    #if canImport(UIKit)
      safeAreaInset(edge: .bottom) {
        if let title {
          Button(action: action) {
            Text(title).fontWeight(.semibold).frame(maxWidth: .infinity)
          }
          .buttonStyle(.glassProminent)
          .foregroundStyle(Palette.onAccent)
          .controlSize(.large)
          .disabled(disabled)
          .padding(16)
        }
      }
    #else
      toolbar {
        if let title {
          ToolbarItem(placement: .confirmationAction) { Button(title, action: action).disabled(disabled) }
        }
      }
    #endif
  }
}
