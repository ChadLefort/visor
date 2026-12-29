import SwiftUI
import VisorKit

struct BlockedHosts: View {
  @Environment(AppModel.self) private var app
  let folder: String
  @State private var allowing: BlockedHost?

  var body: some View {
    ForEach(app.queries[VmsService.blocked(folder)].value?.hosts ?? []) { host in
      HStack(alignment: .firstTextBaseline, spacing: 12) {
        VStack(alignment: .leading, spacing: 2) {
          Text(host.words(\.host)).foregroundStyle(Palette.text)
          Text(VmWords.shared.blocked.note).foregroundStyle(Palette.muted)
        }
        .fixedSize(horizontal: false, vertical: true)

        Spacer(minLength: 0)

        Button(allowing == host ? VmWords.shared.blocked.allowing : VmWords.shared.blocked.allow) { allow(host) }
          .disabled(allowing != nil)
          .accessibilityLabel(host.words(\.allowLabel))
          #if os(macOS)
            .buttonStyle(BoardButtonStyle(small: true))
          #else
            .buttonStyle(.bordered)
          #endif
      }
      .font(.footnote)
    }
  }

  private func allow(_ host: BlockedHost) {
    allowing = host

    Task {
      defer { allowing = nil }

      await app.attempt(host.words(\.failed), VmsService.allow(host, in: folder))
    }
  }
}
