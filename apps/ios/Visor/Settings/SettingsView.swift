import SwiftUI
import UserNotifications
import VisorKit

struct SettingsView: View {
  @Environment(AppModel.self) private var app
  @State private var store = SettingsStore()
  @State private var voices = Resource<[SpeechVoice]>()
  @State private var query = ""

  var body: some View {
    List {
      if shows("Account") {
        Section {
          NavigationLink {
            AccountView()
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
        let members = link.members.filter { shows("Linked instances", $0.name) }

        if !members.isEmpty {
          Section("Linked instances") {
            ForEach(members) { instance in
              let here = instance.url == (app.viewing?.url ?? link.selfURL)

              Button {
                Task { await app.switchTo(instance) }
              } label: {
                HStack(spacing: 12) {
                  InstanceBadge(instance: instance, size: 30)

                  VStack(alignment: .leading, spacing: 1) {
                    Text(instance.name).foregroundStyle(Palette.text)
                    Text(URL(string: instance.url)?.host() ?? instance.url).font(.caption).foregroundStyle(Palette.dim)
                  }

                  Spacer()

                  if here { Text("Showing").font(.footnote).foregroundStyle(Palette.accent) }
                }
              }
              .disabled(here)
            }
          }
          .listRowBackground(Palette.panel)
        }
      }

      section("This iPhone", thisIPhone)

      if let problem = store.read.problem, store.read.value == nil {
        Section("Can't read Visor's settings") {
          Text(problem).font(.footnote).foregroundStyle(Palette.muted)
        }
        .listRowBackground(Palette.panel)
      }

      section("AI", ai)
      section("Work", work)
      section("Visor", visor)
      section("About", about)
    }
    .navigationLinkIndicatorVisibility(.visible)
    .listScreen()
    .navigationTitle("Settings")
    .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .automatic), prompt: "Search settings")
    .overlay { if nothingFound { ContentUnavailableView.search(text: query) } }
    .paletteButton()
    .toolbarTitleDisplayMode(.large)
    .task {
      async let settings: Void = store.load(app.client)
      async let speech: Void = voices.load(app.client) { try await $0.voices() }

      _ = await (settings, speech)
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

  private var thisIPhone: [SettingsRow] {
    [
      SettingsRow(
        "Action button", "iphone.gen3", tint: Palette.orange, value: "Talk to Visor",
        terms: ["Speak replies", "Visor listens", "Siri"]
      ) {
        ActionButtonView()
      },
      SettingsRow("Notifications", "bell", tint: Palette.red, value: "Approvals, blockers") { NotificationsView() },
      SettingsRow(
        "Voice", "mic", tint: Palette.accent, value: voiceSummary,
        terms: ["Dictation", "Speech", "Whisper", "Apple"]
      ) { VoiceView() },
      SettingsRow(
        "Appearance", "paintpalette", tint: Palette.purple, value: ThemeStore.shared.theme.name,
        terms: ["Themes", "App icon matches the theme"]
      ) {
        AppearanceView()
      },
      SettingsRow("Terminal", "apple.terminal", tint: Palette.green) { TerminalSettingsView() },
    ]
  }

  private var ai: [SettingsRow] {
    [
      SettingsRow(
        "Models", "brain", tint: Palette.string, value: defaultModel?.shortName ?? "", terms: ["New chats start on"]
      ) {
        ModelsView(store: store)
      }
    ]
  }

  private var work: [SettingsRow] {
    [
      SettingsRow(
        "Workflow", "point.topleft.down.to.point.bottomright.curvepath", tint: Palette.blue,
        value: store.value(.workflowDefaultMode)?.string?.capitalized ?? "", terms: ["Stages", "Jira"]
      ) {
        WorkflowView(store: store)
      },
      SettingsRow("Projects", "folder", tint: Palette.yellow, value: "\(app.dashboard?.projects?.count ?? 0)") {
        ProjectsView()
      },
    ]
  }

  private var visor: [SettingsRow] {
    [
      SettingsRow(
        "Home", "house", tint: Palette.accent, value: "\(app.homeCards.count) cards",
        terms: ["Customize Home", "cards"]
      ) {
        CustomizeHomeView()
      },
      SettingsRow("Navigation", "dock.rectangle", tint: Palette.purple) { NavigationSettingsView() },
      SettingsRow(
        "Error reports", "ladybug", tint: Palette.red, terms: ["Sentry", "crash", "privacy", "DO_NOT_TRACK"]
      ) {
        ErrorReportsView(store: store)
      },
      SettingsRow("Persona", "person.text.rectangle", tint: Palette.cyan) { PersonaView() },
      SettingsRow("Heartbeat", "waveform.path.ecg", tint: Palette.red, terms: ["Watch", "Recent checks"]) {
        HeartbeatSettingsView()
      },
      SettingsRow("Crons", "clock.arrow.circlepath", tint: Palette.green, value: "\(app.dashboard?.crons?.count ?? 0)")
      {
        CronsView()
      },
      SettingsRow(
        "Connectors", "powerplug", tint: Palette.orange, terms: ["Home Assistant", "Home channel"]
      ) {
        ConnectorsView()
      },
    ]
  }

  private var about: [SettingsRow] {
    [
      SettingsRow("Privacy policy", "hand.raised", tint: Palette.blue, opens: Self.privacyPolicy, terms: ["Privacy"]),
      SettingsRow("Open-source notices", "doc.text", tint: Palette.muted, terms: ["Licences", "Licenses"]) {
        NoticesView()
      },
    ]
  }

  // The page App Store Connect links to as well.
  private static let privacyPolicy = URL(string: "https://visor.chadlefort.com/privacy/")

  private var nothingFound: Bool {
    let instances = app.group.link.map { $0.linked ? $0.members.map(\.name) : [] } ?? []
    let sections = [("This iPhone", thisIPhone), ("AI", ai), ("Work", work), ("Visor", visor), ("About", about)]

    return !shows("Account") && !instances.contains { shows("Linked instances", $0) }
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
            NavigationLink(destination: row.destination) { label(row) }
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
        TintedIcon(symbol: row.icon, tint: row.tint)
      }
      Spacer()
      Text(row.value).foregroundStyle(Palette.muted)
    }
  }
}

private struct SettingsRow: Identifiable {
  let title: String
  let icon: String
  let tint: Color
  let value: String
  let terms: [String]
  let destination: () -> AnyView
  /// A web page the row opens instead of a screen.
  var page: URL?

  var id: String { title }

  init(_ title: String, _ icon: String, tint: Color, opens page: URL?, terms: [String] = []) {
    self.init(title, icon, tint: tint, terms: terms) { EmptyView() }
    self.page = page
  }

  init<Destination: View>(
    _ title: String, _ icon: String, tint: Color, value: String = "", terms: [String] = [],
    @ViewBuilder destination: @escaping () -> Destination
  ) {
    self.title = title
    self.icon = icon
    self.tint = tint
    self.value = value
    self.terms = terms
    self.destination = { AnyView(destination()) }
  }
}

struct AccountView: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    List {
      Section {
        LabeledContent("Name", value: app.owner?.name ?? "")
        LabeledContent("Username", value: app.owner?.username ?? "")
        LabeledContent("Server", value: app.server?.origin.host() ?? "")
      }
      .listRowBackground(Palette.panel)

      Section {
        Button("Sign out", role: .destructive) { app.signOut() }
      }
      .listRowBackground(Palette.panel)
    }
    .listScreen()
    .navigationTitle("Account")
  }
}

struct ActionButtonView: View {
  @AppStorage(AppPreferences.speakReplies) private var speakReplies = AppPreferences.speaksRepliesByDefault
  @AppStorage(AppPreferences.handsFree) private var handsFree = false

  var body: some View {
    List {
      Section {
        control(
          "Ask Visor",
          "Listens and answers without opening the app. Visor's bars move in the Dynamic Island; tap it for the full voice view.",
          symbol: "waveform.badge.mic")
        control("Talk to Visor", "Opens voice mode and listens until you pause", mark: true)
        control("Needs you", "Opens what's waiting on you", symbol: "tray")
        control("New chat", "Opens Visor to start a new chat", symbol: "plus.bubble")
      } header: {
        Text(
          "Visor adds these controls. Pick one for the Action button in iOS Settings, Action Button, Controls. The Action button runs it when you press and hold."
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
    .navigationTitle("Action button")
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

struct NotificationsView: View {
  @Environment(AppModel.self) private var app
  @State private var status: UNAuthorizationStatus = .notDetermined
  /// Whether this Visor sends through a push relay, once it has said.
  @State private var relayed: Bool?
  @Environment(\.openURL) private var openURL

  var body: some View {
    List {
      if !RelayAttest.isSupported {
        unavailable(
          "Visor's push relay only sends to an iPhone that proves with Apple's App Attest that it runs the real Visor app, and this one can't. Simulators and some older iPhones don't have App Attest."
        )
      } else if relayed == false {
        unavailable(
          "This Visor has iPhone notifications turned off. Turn them on under Settings > Notifications on the web.")
      } else {
        Section {
          LabeledContent(
            "Notifications", value: status == .authorized ? "On" : status == .denied ? "Off" : "Not asked yet")

          if status != .authorized, let settings = URL(string: UIApplication.openNotificationSettingsURLString) {
            Button("Turn on in iOS Settings") { openURL(settings) }
          }
        } footer: {
          Text(
            "Approvals, blockers, questions and finished chats arrive with Approve, Reply and Stop right on the notification. Approve and Stop unlock the phone first. Nothing arrives about the conversation you're looking at."
          )
        }
        .listRowBackground(Palette.panel)
      }
    }
    .listScreen()
    .navigationTitle("Notifications")
    .task {
      status = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus

      guard let client = app.homeClient else { return }

      // Left unknown when Visor can't be reached, so only a Visor that said so shows notifications off.
      do { relayed = try await client.pushRelay() != nil } catch {}
    }
  }

  private func unavailable(_ why: String) -> some View {
    Section {
      LabeledContent("Notifications", value: "Unavailable")
    } footer: {
      Text(why)
    }
    .listRowBackground(Palette.panel)
  }
}

struct ModelsView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore

  var body: some View {
    List {
      Section("New chats start on") {
        ForEach(app.catalog.models) { model in
          Button {
            Task {
              await store.save(app.client, now: [.provider: .string(model.provider), .model: .string(model.id)])
            }
          } label: {
            HStack(spacing: 12) {
              ProviderMark(provider: model.provider, size: 18)
              Text(model.name).foregroundStyle(Palette.text)
              Spacer()
              if store.value(.provider)?.string == model.provider && store.value(.model)?.string == model.id {
                Image(systemName: "checkmark").foregroundStyle(Palette.accent)
              }
            }
          }
        }
      }
      .listRowBackground(Palette.panel)
    }
    .listScreen()
    .navigationTitle("Models")
  }
}

struct WorkflowView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore

  var body: some View {
    List {
      Section {
        Picker(
          "New work starts in",
          selection: Binding(
            get: { WorkflowMode(rawValue: store.value(.workflowDefaultMode)?.string ?? "") ?? .manual },
            set: { mode in Task { await store.save(app.client, now: [.workflowDefaultMode: .string(mode.rawValue)]) } }
          )
        ) {
          Text("Manual").tag(WorkflowMode.manual)
          Text("Auto").tag(WorkflowMode.auto)
        }
        .pickerStyle(.segmented)
        .listRowBackground(Color.clear)
      } header: {
        Text("New work starts in")
      } footer: {
        Text("Manual pauses after each stage for your approval. Applies now.")
      }

      Section("Jira") {
        Toggle(
          "Start assigned tickets automatically",
          isOn: Binding(
            get: { store.value(.jiraEnabled)?.bool ?? false },
            set: { on in Task { await store.save(app.client, now: [.jiraEnabled: .bool(on)]) } }
          ))

        Stepper(
          value: Binding(
            get: { jiraMinutes },
            set: {
              store.stage(.jiraIntervalMs, .number(Double(max(JiraInterval.server.minutes.lowerBound, $0)) * 60_000))
            }
          ), in: JiraInterval.server.minutes
        ) {
          HStack {
            Text("Check Jira every")
            Spacer()
            Text(jiraMinutes == 0 ? "Off" : "\(jiraMinutes) min").foregroundStyle(Palette.muted)
          }
        }
      }
      .listRowBackground(Palette.panel)

      Section("Stages") {
        ForEach(Array(stages.enumerated()), id: \.offset) { index, stage in
          HStack {
            Text("\(index + 1)").font(.footnote).foregroundStyle(Palette.dim).frame(width: 22, alignment: .leading)
            Text(stage["name"]?.string ?? "")
            Spacer()
            let badges = [
              stage["readOnly"]?.bool == true ? "Read-only" : nil,
              stage["requiresApproval"]?.bool == true ? "Approval" : nil,
            ].compactMap(\.self)

            if !badges.isEmpty {
              Text(badges.joined(separator: " · ")).font(.footnote).foregroundStyle(Palette.muted)
            }
          }
        }
      }
      .listRowBackground(Palette.panel)
    }
    .listScreen()
    .navigationTitle("Workflow")
    .pinnedBar(.bottom, inset: false) {
      if !store.pending.isEmpty {
        SaveBar(count: store.pending.count, discard: store.discard) { await store.save(app.client) }
      }
    }
  }

  private var stages: [JSONValue] { store.value(.workflow)?["stages"]?.array ?? [] }

  private var jiraMinutes: Int {
    Int((store.value(.jiraIntervalMs)?.number ?? Double(JiraInterval.server.defaultMs)) / 60_000)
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
      // A project opens to its files, as the web's Projects open in Code.
      NavigationLink(value: Route.folder(CodeFolder(path: project.path, name: project.name, detail: "Project"))) {
        HStack(spacing: 12) {
          TintedIcon(symbol: "folder", tint: Palette.orange)

          VStack(alignment: .leading, spacing: 2) {
            Text(project.name).font(.mono(15))
            Text(project.path).font(.footnote).foregroundStyle(Palette.dim).lineLimit(1).truncationMode(.middle)
          }
        }
      }
      .listRowBackground(Palette.panel)
    }
    .listScreen()
    .navigationTitle("Projects")
  }
}

struct AppearanceView: View {
  @Environment(AppModel.self) private var app
  @AppStorage(AppPreferences.themeOverride) private var override = ""
  @AppStorage(AppPreferences.iconFollowsTheme) private var iconFollows = true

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
    }
    .listScreen()
    .navigationTitle("Appearance")
    .onChange(of: override) { Appearance.update(app.dashboard) }
    .onChange(of: iconFollows) { Appearance.updateIcon(ThemeStore.shared.theme) }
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
