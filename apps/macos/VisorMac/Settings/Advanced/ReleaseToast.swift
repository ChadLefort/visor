import SwiftUI
import VisorKit

struct ReleaseToast: View {
  private enum Message: Hashable {
    case release(NewRelease)
    case replaced(String)
    case finished(GroupUpdate.Summary)
  }

  @Environment(AppModel.self) private var app
  @Environment(SettingsModel.self) private var settings
  @Environment(\.openURL) private var openURL
  @Environment(\.setupFinished) private var setupFinished
  @Environment(\.accessibilityReduceMotion) private var still
  @AppStorage("announcedRelease") private var announced = ""
  @State private var shown: Message?

  var body: some View {
    ZStack {
      if let shown {
        HStack(alignment: .top, spacing: Space.sm) {
          mark(of: shown).accessibilityHidden(true)

          VStack(alignment: .leading, spacing: Space.xs) {
            Text(title(of: shown)).font(.desk(.row, weight: .medium)).foregroundStyle(Palette.text)

            if let detail = detail(of: shown) {
              Text(detail).font(.desk(.caption)).foregroundStyle(Palette.muted)
                .fixedSize(horizontal: false, vertical: true)
            }

            HStack(spacing: Space.xs) { buttons(for: shown) }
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
    .onChange(of: setupFinished ? app.dashboard?.newRelease : nil, initial: true) { _, release in announce(release) }
    .task(id: app.group.updates.running) { if app.group.updates.running { await app.group.updates.watch() } }
    .onChange(of: app.group.updates.outcome) { if let summary = $1 { finish(summary) } }
    .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
      lookForNewApp()
    }
  }

  private func announce(_ release: NewRelease?) {
    lookForNewApp()

    guard let release, announced != release.url.absoluteString else { return }

    announced = release.url.absoluteString
    shown = .release(release)
  }

  private func finish(_ summary: GroupUpdate.Summary) {
    shown = .finished(summary)
    lookForNewApp()
  }

  private func lookForNewApp() {
    if case .finished(let summary) = shown, !summary.complete { return }

    if let version = ReplacedApp.newVersion() { shown = .replaced(version) }
  }

  private func mark(of message: Message) -> some View {
    let (symbol, color) =
      switch message {
      case .release: ("info.circle", Palette.blue)
      case .replaced: ("checkmark.circle", Palette.green)
      case .finished(let summary):
        summary.complete ? ("checkmark.circle", Palette.green) : ("exclamationmark.triangle", Palette.yellow)
      }

    return Image(systemName: symbol).foregroundStyle(color)
  }

  private func title(of message: Message) -> String {
    switch message {
    case .release(let release): release.title
    case .replaced(let version): "Visor \(version) is installed"
    case .finished(let summary): summary.title
    }
  }

  private func detail(of message: Message) -> String? {
    switch message {
    case .release(let release): release.update
    case .finished(let summary): summary.detail
    case .replaced: "This window is still the old version. Your agents keep working while it reopens."
    }
  }

  @ViewBuilder
  private func buttons(for message: Message) -> some View {
    switch message {
    case .release(let release):
      if let offer = release.offer {
        Button(GroupUpdate.words.start(offer)) {
          settings.page = offer == .all ? "Instances" : "Advanced"
          app.showSettings()
          close()
          Task { await app.startUpdate() }
        }
      }

      Button(ReleaseCheckWords.shared.link) {
        openURL(release.url)
        close()
      }
    case .replaced:
      Button("Reopen Visor", action: ReplacedApp.reopen)
    case .finished:
      if ReplacedApp.newVersion() != nil { Button("Reopen Visor", action: ReplacedApp.reopen) }
    }
  }

  private func close() { shown = nil }
}
