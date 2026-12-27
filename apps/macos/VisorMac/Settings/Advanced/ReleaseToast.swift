import SwiftUI
import VisorKit

struct ReleaseToast: View {
  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL
  @Environment(\.accessibilityReduceMotion) private var still
  @AppStorage("announcedRelease") private var announced = ""
  @State private var shown: NewRelease?

  var body: some View {
    ZStack {
      if let shown {
        HStack(alignment: .top, spacing: Space.sm) {
          Image(systemName: "info.circle").foregroundStyle(Palette.blue).accessibilityHidden(true)

          VStack(alignment: .leading, spacing: Space.xs) {
            Text(shown.title).font(.desk(.row, weight: .medium)).foregroundStyle(Palette.text)

            if let update = shown.update {
              Text(update).font(.desk(.caption)).foregroundStyle(Palette.muted)
                .fixedSize(horizontal: false, vertical: true)
            }

            Button(ReleaseCheckWords.shared.link) {
              openURL(shown.url)
              close()
            }
            .buttonStyle(BoardButtonStyle(small: true))
            .padding(.top, Space.xxs)
          }
          .frame(maxWidth: .infinity, alignment: .leading)

          Button("Close", systemImage: "xmark", action: close)
            .labelStyle(QuietIconLabel())
            .buttonStyle(QuietButtonStyle())
        }
        .padding(Space.md)
        .frame(width: 360)
        .floatingPanel(radius: Space.md, fill: Palette.panel, over: .page)
        .padding(Space.md)
        .accessibilityElement(children: .contain)
        .transition(still ? .opacity : .move(edge: .trailing).combined(with: .opacity))
      }
    }
    .animation(still ? nil : DeskMotion.enter, value: shown)
    .onChange(of: app.dashboard?.newRelease, initial: true) { _, release in
      guard let release, announced != release.url.absoluteString else { return }

      announced = release.url.absoluteString
      shown = release
    }
  }

  private func close() { shown = nil }
}
