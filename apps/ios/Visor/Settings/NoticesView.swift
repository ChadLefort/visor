import SwiftUI

/// The licences of what the app carries from other projects, as `bun run notices` writes them.
struct NoticesView: View {
  private let notices = Bundle.main.url(forResource: "THIRD-PARTY-NOTICES", withExtension: "md")
    .flatMap { try? String(contentsOf: $0, encoding: .utf8) }

  var body: some View {
    ScrollView {
      Text(notices ?? "This build has no notices file.")
        .font(.mono(12))
        .foregroundStyle(Palette.text)
        .textSelection(.enabled)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
    }
    .screenBackground()
    .navigationTitle("Open-source notices")
    .navigationBarTitleDisplayMode(.inline)
  }
}
