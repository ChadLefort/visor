import SwiftUI
import VisorKit

struct SettingsRow: Identifiable {
  let title: String
  let icon: String
  let brandMark: String?
  let value: String
  let terms: [String]
  let destination: () -> AnyView
  var page: URL?

  var id: String { title }

  init(_ title: String, _ icon: String, opens page: URL?, terms: [String] = []) {
    self.init(title, icon, terms: terms) { EmptyView() }
    self.page = page
  }

  init<Destination: View>(
    _ title: String, _ icon: String, brandMark: String? = nil, value: String = "", terms: [String] = [],
    @ViewBuilder destination: @escaping () -> Destination
  ) {
    self.title = title
    self.icon = icon
    self.brandMark = brandMark
    self.value = value
    self.terms = terms
    self.destination = { AnyView(destination()) }
  }

  init<Destination: View>(
    section: SettingsSection, value: String = "", extraTerms: [String] = [],
    @ViewBuilder destination: @escaping () -> Destination
  ) {
    self.init(
      section.title,
      section.systemImage,
      brandMark: section.brandMark,
      value: value,
      terms: section.terms + section.settings.map(\.label) + extraTerms,
      destination: destination)
  }
}

struct SettingsGroup: Identifiable {
  let title: String
  let rows: [SettingsRow]

  var id: String { title }

  func found(_ query: String) -> [SettingsRow] {
    SettingsSearch.matches(query, title) ? rows : rows.filter { SettingsSearch.matches(query, [$0.title] + $0.terms) }
  }
}

enum SettingsSearch {
  static let linkedTerms = ["Linked instances", "Restart backend", "Backends"]

  static func matches(_ query: String, _ titles: String...) -> Bool { matches(query, titles) }

  static func matches(_ query: String, _ titles: [String]) -> Bool {
    let term = query.trimmingCharacters(in: .whitespaces)

    return term.isEmpty || titles.contains { $0.localizedCaseInsensitiveContains(term) }
  }
}

struct SettingsPages {
  let app: AppModel
  let store: SettingsStore
  let voices: Resource<[SpeechVoice]>
  let logins: ModelLogins

  var voiceSummary: String {
    let engine = WhisperStore.shared.engine.title

    if let name = voices.value?.first(where: { $0.id == app.dashboard?.speech?.voice })?.name, !name.isEmpty {
      return "\(engine) · \(name)"
    }

    return engine
  }

  private var defaultModel: ModelOption? {
    let provider = store.value(.provider)?.string
    let id = store.value(.model)?.string

    return app.catalog.models.first { $0.provider == provider && $0.id == id } ?? app.catalog.defaultModel
  }

  var mcpServersOff: String {
    let off = store.value(.disabledMcpServers)?.array?.count ?? 0

    return off == 0 ? "" : "\(off) off"
  }

  var ai: SettingsGroup {
    SettingsGroup(
      title: "AI",
      rows: [
        models, providers,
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

  var models: SettingsRow {
    SettingsRow(
      "Models", "brain", value: defaultModel?.shortName ?? "",
      terms: [
        "New chats start on", "Thinking", "Fast mode", "Prompt cache", "Summarize long chats early", "Commit messages",
      ]
    ) {
      ModelsView(store: store)
    }
  }

  var providers: SettingsRow {
    SettingsRow(
      "Model providers", "person.badge.key", value: logins.status.value.map { "\($0.connected.count)" } ?? "",
      terms: ["Sign in", "Sign out", "Reconnect", "API key", "Providers"]
    ) {
      ModelProvidersView(logins: logins)
    }
  }

  var work: SettingsGroup { SettingsGroup(title: "Work", rows: [workflow, projects]) }

  var workflow: SettingsRow {
    SettingsRow(
      "Workflow", "point.topleft.down.to.point.bottomright.curvepath",
      value: store.value(.workflowDefaultMode)?.string?.capitalized ?? "",
      terms: ["Stages", "Jira", "Pause automatic runs", "Spend cap", "Clean up chats"]
    ) {
      WorkflowView(store: store)
    }
  }

  var projects: SettingsRow {
    SettingsRow("Projects", "folder", value: "\(app.dashboard?.projects?.count ?? 0)") {
      ProjectsView()
    }
  }

  var home: SettingsRow {
    SettingsRow(
      "Home", "house", value: "\(app.homeCards.count) cards",
      terms: ["Customize Home", "cards"]
    ) {
      CustomizeHomeView()
    }
  }

  var visor: [SettingsRow] { [calendars, errorReports, persona, memory, heartbeat, crons, connectors] }

  var calendars: SettingsRow {
    SettingsRow(
      "Calendars", "calendar", terms: ["New events go to", "Hidden calendars", "Google", "Home Assistant"]
    ) {
      CalendarsView(store: store)
    }
  }

  var errorReports: SettingsRow {
    SettingsRow(
      "Error reports", "ladybug", terms: ["Sentry", "crash", "privacy", "DO_NOT_TRACK"]
    ) {
      ErrorReportsView(store: store)
    }
  }

  var persona: SettingsRow { SettingsRow("Persona", "person.text.rectangle") { PersonaView() } }

  var memory: SettingsRow {
    SettingsRow("Memory", "brain", terms: ["Entries", "Flagged", "Review on a schedule"]) { MemoryView() }
  }

  var heartbeat: SettingsRow {
    SettingsRow("Heartbeat", "waveform.path.ecg", terms: ["Watch", "Recent checks"]) {
      HeartbeatSettingsView()
    }
  }

  var crons: SettingsRow {
    SettingsRow("Crons", "clock.arrow.circlepath", value: "\(app.dashboard?.crons?.count ?? 0)") {
      CronsView()
    }
  }

  var connectors: SettingsRow {
    SettingsRow(
      "Connectors", "powerplug", terms: ["Home Assistant", "Home channel", "Beszel", "Jira"]
    ) {
      ConnectorsView()
    }
  }

  var about: SettingsGroup {
    SettingsGroup(
      title: "About",
      rows: [
        SettingsRow(
          "Diagnostics", "stethoscope",
          terms: ["Logs", "Copy diagnostics", "Export diagnostics", "Debug", "Support"]
        ) {
          DiagnosticsView()
        },
        SettingsRow("Privacy policy", "hand.raised", opens: VisorSite.page("/privacy/"), terms: ["Privacy"]),
        SettingsRow("Open-source notices", "doc.text", terms: ["Licences", "Licenses"]) {
          NoticesView()
        },
      ])
  }

  func linkedRows(_ query: String) -> [LinkMember] {
    guard let link = app.group.link, link.linked else { return [] }

    return link.members.filter { SettingsSearch.matches(query, SettingsSearch.linkedTerms + [$0.name]) }
  }

  func load() async {
    async let settings: Void = store.load(app.queries)
    async let speech: Void = voices.load(app.client) { try await $0.voices() }
    async let providers: Void = logins.load(app)

    _ = await (settings, speech, providers)
  }
}
