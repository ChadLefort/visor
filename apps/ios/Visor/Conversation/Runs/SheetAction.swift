import SwiftUI

extension View {
  func sheetAction(_ title: String?, disabled: Bool, action: @escaping () -> Void) -> some View {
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
  }
}
