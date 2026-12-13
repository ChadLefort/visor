import SwiftUI
import VisorKit

struct SettingsView: View {
  @Environment(AppModel.self) private var app
  @State private var store = SettingsStore()
  @State private var voices = Resource<[SpeechVoice]>()
  @State private var logins = ModelLogins()
  @State private var query = ""

  var body: some View {
    List {
      if shows("Account") {
        Section {
          NavigationLink {
            AccountView().toolbarTitleDisplayMode(.inline)
          } label: {
            HStack(spacing: 14) {
              AccountAvatar(owner: app.owner, size: 48)

              VStack(alignment: .leading, spacing: 2) {
                Text(app.owner?.name ?? "Owner").font(.headline)
                Text("Account · this iPhone is signed in").font(.footnote).foregroundStyle(Palette.muted)
              }
            }
          }
        }
        .listRowBackground(Palette.panel)
      }

      if let link = app.group.link, link.linked {
        let rows = link.members.filter { shows(Self.linkedTerms + [$0.name]) }

        if !rows.isEmpty {
          let backends = app.group.backends

          LinkedInstancesSection(
            group: link.members, rows: rows, shown: app.viewing?.url ?? link.selfURL,
            notes: backends.notes(for: link.members), restartable: backends.restartable(link.members),
            pending: backends.pending, anyAvailable: backends.anyAvailable,
            open: { instance in Task { await app.switchTo(instance) } },
            restart: { backends.restart($0, last: link.selfURL) }
          )
        }
      }

      section("This iPhone", thisIPhone)

      if let problem = store.read.problem, store.read.value == nil {
        Section("Can't read Visor's settings") {
          Text(problem).font(.footnote).foregroundStyle(Palette.muted)
        }
        .listRowBackground(Palette.panel)
      }

      if store.restartRequired { RestartNotice() }

      section("AI", ai)
      section("Work", work)
      section("Visor", visor)
      section("About", about)
    }
    .navigationLinkIndicatorVisibility(.visible)
    .listScreen()
    .pageTitle("Settings")
    .searchInBar("Search settings", text: $query)
    .overlay { if nothingFound { ContentUnavailableView.search(text: query) } }
    .task(id: app.group.link?.linked == true) {
      if app.group.link?.linked == true { await app.group.backends.watch() }
    }
    .task {
      async let settings: Void = store.load(app.client)
      async let speech: Void = voices.load(app.client) { try await $0.voices() }
      async let providers: Void = logins.load(app)

      _ = await (settings, speech, providers)
    }
    .alert(
      "Couldn't save",
      isPresented: Binding(get: { store.failure != nil }, set: { if !$0 { store.failure = nil } })
    ) {
      Button("OK", role: .cancel) {}
    } message: {
      Text(store.failure ?? "")
    }
  }

  private var voiceSummary: String {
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

  private var mcpServersOff: String {
    let off = store.value(.disabledMcpServers)?.array?.count ?? 0

    return off == 0 ? "" : "\(off) off"
  }

  private var thisIPhone: [SettingsRow] {
    [
      SettingsRow(
        "Action button", "iphone.gen3", value: "Talk to Visor",
        terms: ["Speak replies", "Visor listens", "Siri"]
      ) {
        ActionButtonView()
      },
      SettingsRow(
        "Notifications", "bell", value: "Approvals, blockers", terms: ["iPhone notifications", "Reminders", "Devices"]
      ) { NotificationsView(store: store) },
      SettingsRow(
        "Voice", "mic", value: voiceSummary,
        terms: ["Dictation", "Speech", "Whisper", "Apple"]
      ) { VoiceView() },
      SettingsRow(
        "Appearance", "paintpalette", value: ThemeStore.shared.theme.name,
        terms: ["Themes", "App icon matches the theme", "Messages on opposite sides", "Show thinking", "Conversations"]
      ) {
        AppearanceView(store: store)
      },
      SettingsRow("Terminal", "apple.terminal") { TerminalSettingsView() },
    ]
  }

  private var ai: [SettingsRow] {
    [
      SettingsRow(
        "Models", "brain", value: defaultModel?.shortName ?? "",
        terms: ["New chats start on", "Thinking", "Fast mode", "Prompt cache", "Commit messages"]
      ) {
        ModelsView(store: store)
      },
      SettingsRow(
        "Model providers", "person.badge.key", value: logins.status.value.map { "\($0.connected.count)" } ?? "",
        terms: ["Sign in", "Sign out", "Reconnect", "API key", "Providers"]
      ) {
        ModelProvidersView(logins: logins)
      },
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
    ]
  }

  private var work: [SettingsRow] {
    [
      SettingsRow(
        "Workflow", "point.topleft.down.to.point.bottomright.curvepath",
        value: store.value(.workflowDefaultMode)?.string?.capitalized ?? "",
        terms: ["Stages", "Jira", "Pause automatic runs", "Spend cap", "Clean up chats"]
      ) {
        WorkflowView(store: store)
      },
      SettingsRow("Projects", "folder", value: "\(app.dashboard?.projects?.count ?? 0)") {
        ProjectsView()
      },
    ]
  }

  private var visor: [SettingsRow] {
    [
      SettingsRow(
        "Home", "house", value: "\(app.homeCards.count) cards",
        terms: ["Customize Home", "cards"]
      ) {
        CustomizeHomeView()
      },
      SettingsRow("Navigation", "dock.rectangle") { NavigationSettingsView() },
      SettingsRow(
        "Calendars", "calendar", terms: ["New events go to", "Hidden calendars", "Google", "Home Assistant"]
      ) {
        CalendarsView(store: store)
      },
      SettingsRow(
        "Error reports", "ladybug", terms: ["Sentry", "crash", "privacy", "DO_NOT_TRACK"]
      ) {
        ErrorReportsView(store: store)
      },
      SettingsRow("Persona", "person.text.rectangle") { PersonaView() },
      SettingsRow("Memory", "brain", terms: ["Entries", "Flagged", "Review on a schedule"]) { MemoryView() },
      SettingsRow("Heartbeat", "waveform.path.ecg", terms: ["Watch", "Recent checks"]) {
        HeartbeatSettingsView()
      },
      SettingsRow("Crons", "clock.arrow.circlepath", value: "\(app.dashboard?.crons?.count ?? 0)") {
        CronsView()
      },
      SettingsRow(
        "Connectors", "powerplug", terms: ["Home Assistant", "Home channel", "Beszel", "Jira"]
      ) {
        ConnectorsView()
      },
    ]
  }

  private var about: [SettingsRow] {
    [
      SettingsRow("Privacy policy", "hand.raised", opens: Self.privacyPolicy, terms: ["Privacy"]),
      SettingsRow("Open-source notices", "doc.text", terms: ["Licences", "Licenses"]) {
        NoticesView()
      },
    ]
  }

  private static let privacyPolicy = VisorSite.page("/privacy/")
  private static let linkedTerms = ["Linked instances", "Restart backend", "Backends"]

  private var nothingFound: Bool {
    let instances = app.group.link.map { $0.linked ? $0.members.map(\.name) : [] } ?? []
    let sections = [("This iPhone", thisIPhone), ("AI", ai), ("Work", work), ("Visor", visor), ("About", about)]

    return !shows("Account") && !instances.contains { shows(Self.linkedTerms + [$0]) }
      && !sections.contains { title, rows in shows(title) || rows.contains { shows([$0.title] + $0.terms) } }
  }

  private func shows(_ titles: String...) -> Bool { shows(titles) }

  private func shows(_ titles: [String]) -> Bool {
    let term = query.trimmingCharacters(in: .whitespaces)

    return term.isEmpty || titles.contains { $0.localizedCaseInsensitiveContains(term) }
  }

  @ViewBuilder
  private func section(_ title: String, _ rows: [SettingsRow]) -> some View {
    let shown = shows(title) ? rows : rows.filter { shows([$0.title] + $0.terms) }

    if !shown.isEmpty {
      Section(title) {
        ForEach(shown) { row in
          if let page = row.page {
            Link(destination: page) { label(row) }.foregroundStyle(Palette.text)
          } else {
            NavigationLink {
              row.destination().toolbarTitleDisplayMode(.inline)
            } label: {
              label(row)
            }
          }
        }
      }
      .listRowBackground(Palette.panel)
    }
  }

  private func label(_ row: SettingsRow) -> some View {
    HStack {
      Label {
        Text(row.title)
      } icon: {
        RowIcon(symbol: row.icon)
      }
      Spacer()
      Text(row.value).foregroundStyle(Palette.muted)
    }
  }
}

private struct SettingsRow: Identifiable {
  let title: String
  let icon: String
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
    _ title: String, _ icon: String, value: String = "", terms: [String] = [],
    @ViewBuilder destination: @escaping () -> Destination
  ) {
    self.title = title
    self.icon = icon
    self.value = value
    self.terms = terms
    self.destination = { AnyView(destination()) }
  }
}

struct ActionButtonView: View {
  @AppStorage(VoiceSettings.speakReplies) private var speakReplies = VoiceSettings.speaksRepliesByDefault
  @AppStorage(VoiceSettings.handsFree) private var handsFree = VoiceSettings.defaultHandsFree

  var body: some View {
    List {
      Section {
        control(
          "Ask Visor",
          "Listens and answers without opening the app. Tap the Dynamic Island for the full voice view.",
          symbol: "waveform.badge.mic")
        control("Talk to Visor", "Opens voice mode and listens until you pause", mark: true)
        control("Needs you", "Opens what's waiting on you", symbol: "tray")
        control("New chat", "Opens Visor to start a new chat", symbol: "plus.bubble")
      } header: {
        Text(
          "Pick one in iOS Settings, Action Button, Controls. Press and hold the Action button to run it."
        )
        .textCase(nil)
        .font(.subheadline)
        .foregroundStyle(Palette.muted)
        .padding(.bottom, 8)
      }
      .listRowBackground(Palette.panel)

      Section {
        Toggle("Speak replies", isOn: $speakReplies)
        Picker("Visor listens", selection: $handsFree) {
          Text("While I hold").tag(false)
          Text("Until I pause").tag(true)
        }
      } footer: {
        Text("Also on Siri as \"Talk to Visor\", in Control Center and on the Lock Screen.")
      }
      .listRowBackground(Palette.panel)
    }
    .listScreen()
    .pageTitle("Action button")
  }

  private func control(_ title: String, _ detail: String, mark: Bool = false, symbol: String = "") -> some View {
    HStack(spacing: 14) {
      Group {
        if mark { MascotMark().frame(width: 30) } else { Image(systemName: symbol).foregroundStyle(Palette.yellow) }
      }
      .frame(width: 44, height: 44)
      .background(Palette.panelDark, in: .circle)

      VStack(alignment: .leading, spacing: 2) {
        Text(title).font(.body.weight(.medium))
        Text(detail).font(.footnote).foregroundStyle(Palette.muted)
      }
    }
  }
}

struct RestartNotice: View {
  var body: some View {
    Section {
      Text("Restart Visor's backend to apply saved changes.").font(.footnote).foregroundStyle(Palette.muted)
    }
    .listRowBackground(Palette.panel)
  }
}

struct SaveBar: View {
  let count: Int
  var canSave = true
  let discard: () -> Void
  let save: () async -> Void

  var body: some View {
    HStack(spacing: 14) {
      VStack(alignment: .leading, spacing: 1) {
        Text(count == 1 ? "1 unsaved change" : "\(count) unsaved changes").font(
          .subheadline.weight(.semibold))
      }

      Spacer()

      Button("Discard", action: discard).foregroundStyle(Palette.text)

      Button("Save changes") { Task { await save() } }
        .fontWeight(.semibold)
        .buttonStyle(.glassProminent)
        .foregroundStyle(Palette.onAccent)
        .disabled(!canSave)
    }
    .padding(.horizontal, 18)
    .padding(.vertical, 12)
    .glassEffect(Palette.glass, in: .capsule)
    .padding(.horizontal, 12)
  }
}

struct ProjectsView: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    List(app.dashboard?.projects ?? []) { project in
      NavigationLink(value: Route.directory(CodeDirectory(path: project.path, name: project.name, detail: "Project"))) {
        HStack(spacing: 12) {
          RowIcon(symbol: "folder")

          VStack(alignment: .leading, spacing: 2) {
            Text(project.name).font(.mono(15))
            Text(project.path).font(.footnote).foregroundStyle(Palette.dim).lineLimit(1).truncationMode(.middle)
          }
        }
      }
      .listRowBackground(Palette.panel)
    }
    .listScreen()
    .pageTitle("Projects")
  }
}

struct AppearanceView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @AppStorage(ThemeSettings.override) private var override = ""
  @AppStorage(ThemeSettings.iconFollowsTheme) private var iconFollows = ThemeSettings.defaultIconFollowsTheme
  @State private var sides: Bool?

  var body: some View {
    List {
      Section {
        choice(nil, title: "Match Visor", detail: app.dashboard?.theme.name ?? "One Dark")
      } footer: {
        Text("Follows the theme picked in Visor's Settings, on every device.")
      }
      .listRowBackground(Palette.panel)

      Section("Themes") {
        ForEach(Appearance.choices(app.dashboard)) { theme in
          choice(theme, title: theme.name, detail: theme.light ? "Light" : "Dark")
        }
      }
      .listRowBackground(Palette.panel)

      Section {
        Toggle("App icon matches the theme", isOn: $iconFollows)
      } footer: {
        Text("Each built-in theme has its own icon. A theme you made in Visor keeps the One Dark icon.")
      }
      .listRowBackground(Palette.panel)

      Section {
        Toggle(
          "Messages on opposite sides",
          isOn: Binding(get: { sides ?? app.dashboard?.messageSides ?? false }, set: saveSides)
        )
        .disabled(app.client == nil || sides != nil)
        Toggle(
          "Show thinking",
          isOn: Binding(
            get: { store.value(.showThinking)?.bool ?? false },
            set: { on in
              Task {
                await store.save(
                  app.client, now: on ? [.showThinking: .bool(true)] : [:], remove: on ? [] : [.showThinking])
              }
            }
          ))
      } header: {
        Text("Conversations")
      } footer: {
        Text(
          "Opposite sides puts your messages on the right and replies on the left. Show thinking shows the model's thinking above its reply when the provider sends it. Both apply on every device."
        )
      }
      .listRowBackground(Palette.panel)
    }
    .listScreen()
    .pageTitle("Appearance")
    .onChange(of: override) { Appearance.update(app.dashboard) }
    .onChange(of: iconFollows) { Appearance.updateIcon(ThemeStore.shared.theme) }
  }

  private func saveSides(_ on: Bool) {
    guard let client = app.client else { return }

    sides = on

    Task {
      do {
        try await client.saveMessageSides(on)
        await app.live.refresh()
      } catch {
        store.failure = error.localizedDescription
      }

      sides = nil
    }
  }

  private func choice(_ theme: VisorTheme?, title: String, detail: String) -> some View {
    Button {
      override = theme?.id ?? ""
    } label: {
      HStack(spacing: 12) {
        Swatch(theme: theme ?? app.dashboard?.theme ?? .oneDark)

        VStack(alignment: .leading, spacing: 1) {
          Text(title).foregroundStyle(Palette.text)
          Text(detail).font(.footnote).foregroundStyle(Palette.muted)
        }

        Spacer()

        if override == (theme?.id ?? "") { Image(systemName: "checkmark").foregroundStyle(Palette.accent) }
      }
    }
  }
}

struct Swatch: View {
  let theme: VisorTheme

  var body: some View {
    let color = { (key: String) in theme.palette[key].flatMap(Color.init(hexString:)) ?? .gray }

    HStack(spacing: 3) {
      Circle().fill(color("accent")).frame(width: 9, height: 9)
      Circle().fill(color("text")).frame(width: 9, height: 9)
    }
    .frame(width: 40, height: 28)
    .background(color("panel"), in: .rect(cornerRadius: 7))
    .overlay(RoundedRectangle(cornerRadius: 7).stroke(color("border")))
  }
}
