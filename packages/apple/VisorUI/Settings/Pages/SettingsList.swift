import SwiftUI

struct SettingsList<Content: View>: View {
  @ViewBuilder let content: Content

  var body: some View {
    #if canImport(UIKit)
      List { content }.listScreen()
    #else
      Form { content }
        .formStyle(SettingsCardForm())
        .buttonStyle(SettingsRowButton())
    #endif
  }
}

#if !canImport(UIKit)
  private struct SettingsRowButton: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
      configuration.label
        .foregroundStyle(configuration.role == .destructive ? Palette.red : Palette.accent)
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(.rect)
        .opacity(configuration.isPressed ? 0.6 : 1)
    }
  }
#endif

extension View {
  // oxlint-disable-next-line visor/comments -- macOS Form shows a field's title as its label
  /// A Mac form shows a field's title as a label beside it.
  func besideRowLabel() -> some View {
    #if canImport(UIKit)
      self
    #else
      labelsHidden()
    #endif
  }
}
