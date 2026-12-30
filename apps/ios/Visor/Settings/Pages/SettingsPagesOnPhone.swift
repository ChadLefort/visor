import SwiftUI
import VisorKit

extension SettingsPages {
  var voiceSummary: String {
    let engine = WhisperStore.shared.engine.title

    if let name = voices.value?.first(where: { $0.id == app.dashboard?.speech?.voice })?.name, !name.isEmpty {
      return "\(engine) · \(name)"
    }

    return engine
  }

  var ai: SettingsGroup {
    SettingsGroup(
      title: "AI",
      rows: [
        models { ModelsView(store: store) },
        providers { ModelProvidersView(logins: logins) },
        SettingsRow(
          "Web search", "globe", value: WebProviders.search.label(store.value(.webSearchProvider)?.string),
          terms: ["Reading web pages"] + (WebProviders.search.choices + WebProviders.fetch.choices).map(\.label)
        ) {
          WebSearchView(store: store)
        },
        SettingsRow(
          "MCP servers", "server.rack", value: mcpServersOff, terms: ["Tools", "mcp.json", "Turn off"]
        ) {
          McpServersView(store: store)
        },
      ])
  }

  var work: SettingsGroup {
    SettingsGroup(title: "Work", rows: [workflow { WorkflowView(store: store) }, projects { ProjectsView() }])
  }

  var home: SettingsRow {
    SettingsRow(
      "Home", "house", value: FrameFormatting.cards(app.homeCards.count),
      terms: ["Customize Home", "cards"]
    ) {
      CustomizeHomeView()
    }
  }

  var visor: [SettingsRow] {
    [
      calendars { CalendarsView(store: store) }, errorReports,
      SettingsRow("Persona", "sparkles") { PersonaView() },
      memory { MemoryView() }, heartbeat, crons, connectors,
    ]
  }

  private var heartbeat: SettingsRow {
    SettingsRow(
      "Heartbeat", "heart", brandMark: BrandMark.heartbeat.rawValue, terms: ["Watch", "Recent checks"]
    ) {
      HeartbeatSettingsView { HeartbeatSections(store: $0) }
    }
  }

  private var crons: SettingsRow {
    SettingsRow("Crons", "calendar.badge.clock", value: "\(app.dashboard?.crons?.count ?? 0)") {
      CronsView()
    }
  }

  private var connectors: SettingsRow {
    SettingsRow(
      "Connectors", "powerplug", terms: ["Home Assistant", "Home channel", "Beszel", "Jira"]
    ) {
      ConnectorsView()
    }
  }
}
