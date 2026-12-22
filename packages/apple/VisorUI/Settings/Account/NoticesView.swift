import SwiftUI

struct NoticesView: View {
  private let notices = Bundle.main.url(forResource: "THIRD-PARTY-NOTICES", withExtension: "md")
    .flatMap { try? String(contentsOf: $0, encoding: .utf8) }

  var body: some View {
    #if canImport(UIKit)
      ScrollView { words.font(.mono(12)).textSelection(.enabled).padding(16) }
        .scrollEdgeFades()
        .screenBackground()
        .pageTitle("Open-source notices")
        .inlineBarTitle()
    #else
      SettingsList {
        Section { MarkdownText(text: text).padding(.vertical, Space.sm) }.settingsSpan()
      }
    #endif
  }

  private var text: String { notices ?? "This build has no notices file." }

  #if canImport(UIKit)
    private var words: some View {
      Text(text).foregroundStyle(Palette.text).frame(maxWidth: .infinity, alignment: .leading)
    }
  #endif
}
