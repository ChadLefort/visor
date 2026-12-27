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
    _ title: String, web id: String, value: String = "", terms: [String] = [],
    @ViewBuilder destination: @escaping () -> Destination
  ) {
    let section = SettingsSection.find(id)

    self.init(
      title, section?.systemImage ?? "gearshape", brandMark: section?.brandMark, value: value, terms: terms,
      destination: destination)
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

  private var defaultModel: ModelOption? {
    let provider = store.value(.provider)?.string
    let id = store.value(.model)?.string

    return app.catalog.models.first { $0.provider == provider && $0.id == id } ?? app.catalog.defaultModel
  }

  var mcpServersOff: String {
    let off = store.value(.disabledMcpServers)?.array?.count ?? 0

    return off == 0 ? "" : "\(off) off"
  }

  func models(_ page: @escaping () -> some View) -> SettingsRow {
    SettingsRow(
      "Models", web: "models", value: defaultModel?.shortName ?? "",
      terms: [
        "New chats start on", "Thinking", "Fast mode", "Prompt cache", "Summarize long chats early", "Commit messages",
      ],
      destination: page)
  }

  func providers(_ page: @escaping () -> some View) -> SettingsRow {
    SettingsRow(
      "Model providers", web: "providers", value: logins.status.value.map { "\($0.connected.count)" } ?? "",
      terms: ["Sign in", "Sign out", "Reconnect", "API key", "Providers"],
      destination: page)
  }

  func workflow(_ page: @escaping () -> some View) -> SettingsRow {
    SettingsRow(
      "Workflow", web: "workflow",
      value: store.value(.workflowDefaultMode)?.string?.capitalized ?? "",
      terms: ["Stages", "Jira", "Pause automatic runs", "Spend cap", "Clean up chats"],
      destination: page)
  }

  func projects(terms: [String] = [], _ page: @escaping () -> some View) -> SettingsRow {
    SettingsRow(
      "Projects", web: "projects", value: "\(app.dashboard?.projects?.count ?? 0)", terms: terms, destination: page)
  }

  func calendars(_ page: @escaping () -> some View) -> SettingsRow {
    SettingsRow(
      "Calendars", web: "calendars", terms: ["New events go to", "Hidden calendars", "Google", "Home Assistant"],
      destination: page)
  }

  var errorReports: SettingsRow {
    SettingsRow(
      "Error reports", "ladybug", terms: ["Sentry", "crash", "privacy", "DO_NOT_TRACK"]
    ) {
      ErrorReportsView(store: store)
    }
  }

  func memory(_ page: @escaping () -> some View) -> SettingsRow {
    SettingsRow("Memory", web: "memory", terms: ["Entries", "Flagged", "Review on a schedule"], destination: page)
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
        }
      ]
        + HelpPage.all.map { SettingsRow($0.label, $0.icon, opens: $0.url, terms: ["Help"]) }
        + [
          SettingsRow("Open-source notices", "doc.text", terms: ["Licences", "Licenses"]) {
            NoticesView()
          }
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

extension HelpPage {
  fileprivate var icon: String {
    switch id {
    case .docs: "book"
    case .releases: "scroll"
    case .problem: "exclamationmark.bubble"
    case .privacy: "hand.raised"
    }
  }
}
