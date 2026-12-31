import SwiftUI
import VisorKit

struct BotPage: View {
  enum Tab: String, CaseIterable {
    case overview, crons, heartbeat, persona, voice, connectors

    var title: String { rawValue.capitalized }
  }

  static let connectors = Connector.bot.flatMap(\.connectors)

  @Environment(AppModel.self) private var app
  @State private var tab = Tab.overview
  @State private var connector: Connector?

  var body: some View {
    BotFrame(tab: $tab, alert: app.problems(Self.connectors).isEmpty ? nil : .connectors) {
      switch tab {
      case .overview:
        OverviewView(show: { tab = $0 }) {
          tab = .connectors
          connector = $0
        }
      case .crons: CronsView()
      case .heartbeat: HeartbeatSettingsView { HeartbeatSections(store: $0) }
      case .persona: PersonaView()
      case .voice: VoiceView()
      case .connectors: ConnectorsView { connector = $0 }
      }
    }
    .readsConnectors(Self.connectors)
    .sheet(item: $connector) { ConnectorSheet(connector: $0) }
    .pageTitle("Bot")
  }
}

struct BotGhost: View {
  var body: some View { BotFrame(tab: .constant(.overview), alert: nil) { OverviewGhost() } }
}

private struct BotFrame<Content: View>: View {
  @Binding var tab: BotPage.Tab
  let alert: BotPage.Tab?
  @ViewBuilder let content: Content

  var body: some View {
    content
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .pageTools(room: 960) {
        PageTool(.leading) {
          DeskSegments(
            label: "Bot sections", selection: $tab, choices: BotPage.Tab.allCases.map { (value: $0, title: $0.title) },
            tabs: true, alert: alert)
        }
      }
  }
}

struct BotAbout: View {
  let text: String

  init(_ text: String) { self.text = text }

  var body: some View {
    Section {
      Text(text).font(.desk(.body)).foregroundStyle(Palette.muted)
        .fixedSize(horizontal: false, vertical: true)
    }
    .settingsBare()
  }
}
