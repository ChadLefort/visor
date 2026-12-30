import SwiftUI

struct SettingsList<Content: View>: View {
  @ViewBuilder let content: Content

  var body: some View {
    #if canImport(UIKit)
      List { Group { content }.listRowBackground(Palette.panel) }.listScreen()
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
