import SwiftUI
import VisorKit

struct SettingsView: View {
  @Environment(AppModel.self) private var app
  @State private var store = SettingsStore()
  @State private var voices = Resource<[SpeechVoice]>()
  @State private var logins = ModelLogins()
  @State private var query = ""
  #if DEBUG
    @State private var openedSection: String?
  #endif

  var body: some View {
    List {
      if SettingsSearch.matches(query, "Account") {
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

      LinkedVisors(rows: pages.linkedRows(query))

      section(groups[0])

      if let problem = store.problem, store.snapshot == nil {
        Section("Can't read Visor's settings") {
          Text(problem).font(.footnote).foregroundStyle(Palette.muted)
        }
        .listRowBackground(Palette.panel)
      }

      if store.restartRequired { RestartNotice() }

      ForEach(groups.dropFirst()) { section($0) }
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
      await pages.load()
      #if DEBUG
        if let asked = DemoMode.panel, asked.hasPrefix("settings:") {
          openedSection = String(asked.dropFirst("settings:".count))
        }
      #endif
    }
    #if DEBUG
      .navigationDestination(item: $openedSection) { id in
        debugDestination(id).toolbarTitleDisplayMode(.inline)
      }
    #endif
    .alert(
      "Couldn't save",
      isPresented: Binding(get: { store.failure != nil }, set: { if !$0 { store.failure = nil } })
    ) {
      Button("OK", role: .cancel) {}
    } message: {
      Text(store.failure ?? "")
    }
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
        "Voice", "mic", value: pages.voiceSummary,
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

  private var usage: SettingsRow {
    SettingsRow(
      "Usage", "gauge.open.with.lines.needle.33percent",
      value: HomeUsageLimit.tightest(app).first.map { UsagePercent.text($0.percent) } ?? "",
      terms: ["Limits", "Spend", "Tokens", "Usage ring"]
    ) {
      UsageScreen()
    }
  }

  private var pages: SettingsPages { SettingsPages(app: app, store: store, voices: voices, logins: logins) }

  private var aiGroup: SettingsGroup {
    var rows = pages.ai.rows

    if logins.status.value == nil || logins.status.value?.images != nil,
      let section = Self.section("image-generation")
    {
      rows.insert(
        SettingsRow(section: section) { ImageGenerationView(logins: logins) },
        at: min(2, rows.count))
    }

    return SettingsGroup(title: pages.ai.title, rows: rows)
  }

  private var workGroup: SettingsGroup {
    var rows = pages.work.rows

    if let section = Self.section("github") {
      let current = GithubRepositoryFilter.from(setting: store.value(.githubRepositories)?.string)

      rows.append(
        SettingsRow(section: section, value: current == .all ? "" : current.label) {
          GithubSettingsView(store: store)
        })
    }

    if let section = Self.section("jira") {
      let boardName = store.value(.jiraBoard)?["name"]?.string ?? ""

      rows.append(
        SettingsRow(section: section, value: boardName) {
          JiraSettingsView(store: store)
        })
    }

    return SettingsGroup(title: pages.work.title, rows: rows)
  }

  private var editorRow: SettingsRow {
    if let section = Self.section("editor") {
      return SettingsRow(section: section) { EditorSettingsView(store: store) }
    }

    return SettingsRow("Editor", "chevron.left.forwardslash.chevron.right") { EditorSettingsView(store: store) }
  }

  private var frameRow: SettingsRow {
    if let section = Self.section("frame") {
      return SettingsRow(section: section) { PhoneFrameSettingsView() }
    }

    return SettingsRow("Frame", "photo.on.rectangle") { PhoneFrameSettingsView() }
  }

  private static func section(_ id: String) -> SettingsSection? {
    SettingsSection.shown(on: [.imageGeneration]).first { $0.id == id }
  }

  private var groups: [SettingsGroup] {
    let pages = pages

    return [
      SettingsGroup(title: "This iPhone", rows: thisIPhone),
      aiGroup,
      workGroup,
      SettingsGroup(
        title: "Visor",
        rows: [
          pages.home, usage,
          SettingsRow("Navigation", "dock.rectangle") { NavigationSettingsView() },
          editorRow, frameRow,
        ] + pages.visor),
      pages.about,
    ]
  }

  private var nothingFound: Bool {
    !SettingsSearch.matches(query, "Account") && pages.linkedRows(query).isEmpty
      && groups.allSatisfy { $0.found(query).isEmpty }
  }

  @ViewBuilder
  private func section(_ group: SettingsGroup) -> some View {
    let shown = group.found(query)

    if !shown.isEmpty {
      Section(group.title) {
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
        if let brandMark = row.brandMark {
          Image(brandMark)
            .renderingMode(.template)
            .resizable()
            .scaledToFit()
            .foregroundStyle(Palette.muted)
            .frame(width: 17, height: 17)
            .frame(width: 28, height: 28)
        } else {
          RowIcon(symbol: row.icon)
        }
      }
      Spacer()
      Text(row.value).foregroundStyle(Palette.muted)
    }
  }

  #if DEBUG
    @ViewBuilder
    private func debugDestination(_ id: String) -> some View {
      switch id {
      case "github": GithubSettingsView(store: store)
      case "jira": JiraSettingsView(store: store)
      case "image-generation": ImageGenerationView(logins: logins)
      case "editor": EditorSettingsView(store: store)
      case "frame": PhoneFrameSettingsView()
      case "memory": MemoryView()
      case "calendars": CalendarsView(store: store)
      default: EmptyView()
      }
    }
  #endif
}

struct ActionButtonView: View {
  @AppStorage(VoiceSettings.speakReplies) private var speakReplies = VoiceSettings.speaksRepliesByDefault
  @AppStorage(VoiceSettings.handsFree) private var handsFree = VoiceSettings.defaultHandsFree

  var body: some View {
    List {
      Section {
        control(
          "Ask Visor",
          "Answers without opening the app",
          symbol: "waveform.badge.mic")
        control("Talk to Visor", "Opens voice mode", mark: true)
        control("Needs you", "Opens what's waiting on you", symbol: "tray")
        control("New chat", "Opens Visor to start a new chat", symbol: "plus.bubble")
      } header: {
        Text("Pick one in iOS Settings, Action Button, Controls.")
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

struct AppearanceView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @AppStorage(ThemeSettings.override) private var override = ""
  @AppStorage(ThemeSettings.iconFollowsTheme) private var iconFollows = ThemeSettings.defaultIconFollowsTheme

  var body: some View {
    List {
      ThemeSections()

      Section {
        Toggle("App icon matches the theme", isOn: $iconFollows)
      } footer: {
        Text("Themes you made keep the One Dark icon.")
      }
      .listRowBackground(Palette.panel)

      GlassSection()
      ConversationLookSection(store: store)
    }
    .listScreen()
    .pageTitle("Appearance")
    .onChange(of: override) { Appearance.update(app.dashboard) }
    .onChange(of: iconFollows) { Appearance.updateIcon(ThemeStore.shared.theme) }
  }
}

private struct GlassSection: View {
  @Environment(\.accessibilityReduceTransparency) private var plain

  var body: some View {
    @Bindable var glass = GlassLook.shared

    Section {
      Picker("Glass", selection: $glass.level) {
        ForEach(GlassLevel.allCases) { Text($0.title).tag($0) }
      }
      .pickerStyle(.segmented)
      .disabled(plain)
      .accessibilityIdentifier("glass-level")
    } header: {
      Text("Glass")
    } footer: {
      Text(
        plain
          ? "Reduce Transparency is on in the iPhone's Settings, so Visor draws solid."
          : "How much shows through Visor's buttons, bars and composer. This iPhone only.")
    }
    .listRowBackground(Palette.panel)
  }
}
