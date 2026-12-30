import Foundation
import Observation
import SwiftUI
import VisorKit

@Observable
final class SettingsModel {
  static let account = "Account"
  private static let pageKey = "settings.page"

  let store = SettingsStore()
  private(set) var voices = Resource<[SpeechVoice]>()
  private(set) var logins = ModelLogins()
  var instructionDrafts: [String: String] = [:]
  var query = ""
  @ObservationIgnored private var loadedOrigin: URL?
  var page: String { didSet { UserDefaults.standard.set(page, forKey: Self.pageKey) } }

  init() { page = UserDefaults.standard.string(forKey: Self.pageKey) ?? Self.account }

  func shown(in groups: [SettingsGroup]) -> SettingsRow? {
    groups.lazy.flatMap(\.rows).first { $0.id == page } ?? groups.first?.rows.first
  }

  func pages(_ app: AppModel) -> SettingsPages {
    SettingsPages(app: app, store: store, voices: voices, logins: logins)
  }

  func load(_ app: AppModel) async {
    if let origin = app.server?.origin, origin != loadedOrigin {
      loadedOrigin = origin
      voices = Resource()
      logins = ModelLogins()
    }

    await pages(app).load()
  }

  func groups(_ app: AppModel) -> [SettingsGroup] {
    let pages = pages(app)

    return [
      SettingsGroup(title: "General", rows: general(pages, app: app)),
      SettingsGroup(title: "AI", rows: ai(pages)),
      SettingsGroup(
        title: "Work",
        rows: work(pages)),
      SettingsGroup(title: "Connections", rows: connections(pages)),
      SettingsGroup(title: "This computer", rows: thisMac),
      SettingsGroup(title: "Advanced", rows: advanced(pages)),
      SettingsGroup(title: pages.about.title, rows: pages.about.rows.map(headedAbove)),
    ]
  }

  private func general(_ pages: SettingsPages, app: AppModel) -> [SettingsRow] {
    let off = store.value(.sidebarOff)?.array?.count ?? 0

    return [
      SettingsRow(
        "General", "gearshape", value: LaunchAtLogin.shared.isEnabled ? "At login" : "",
        terms: ["Launch at login", "Open at login", "Start Visor when you log in", "Login", "Startup", "Background"]
      ) {
        GeneralSettingsView()
      },
      SettingsRow(
        Self.account, web: "account", value: app.owner?.name ?? "",
        terms: ["Profile", "Name", "Sign out", "Owner", "Setup", "Rerun setup"]
      ) {
        AccountView()
      },
      SettingsRow(
        "Authentication", "lock",
        terms: ["Password", "Two-factor", "2FA", "Backup codes", "Passkeys", "Single sign-on", "OIDC", "SSO"]
      ) {
        AuthenticationView()
      },
      SettingsRow(
        "Appearance", web: "appearance", value: ThemeStore.shared.choice.name,
        terms: [
          "Themes", "Colors", "Dark", "Light", "Window", "Opacity", "Glass", "Transparency", "Blur",
          "Messages on opposite sides", "Bubbles", "Chat layout", "Show thinking", "Reasoning",
        ]
      ) {
        AppearanceView(store: self.store)
      },
      SettingsRow(
        "Keyboard", web: "keyboard", value: Keyboard.shared.preferences.vim ? "Vim" : "",
        terms: ["Shortcuts", "Key bindings", "Keybindings", "Vim", "Leader", "Space", "hjkl"]
      ) {
        KeyBindingsEditor()
      },
      SettingsRow(
        "Editor", web: "editor",
        terms: [
          "Code", "Edit files in Visor", "Format on save", "Autosave", "Copilot", "Copilot suggestions",
          "Word wrap", "Relative line numbers", "Indent guides", "Breadcrumbs", "Languages", "Indent",
          "Vim mappings", "VS Code", "Zed", "Neovim", "Finder", "SSH", "Open in editor", "Preferred editor",
        ]
      ) {
        EditorSettingsView(store: self.store)
      },
      SettingsRow(
        "Notifications", web: "notifications",
        terms: ["Push", "Bell", "Alerts", "Reminders", "Event reminders", "Todo reminders", "Devices", "iPhone"]
      ) {
        NotificationsView(store: self.store)
      },
      pages.calendars { CalendarsView(store: self.store) },
      SettingsRow(
        "Sidebar", web: "sidebar", value: off == 0 ? "" : "\(off) off",
        terms: ["Rail", "Divider", "Order", "Features", "Turn off", "Hide"]
      ) {
        SidebarSettingsView(store: self.store)
      },
    ]
  }

  private func ai(_ pages: SettingsPages) -> [SettingsRow] {
    var rows: [SettingsRow] = [
      pages.models { ModelsView(store: self.store) },
      SettingsRow(
        "Instructions and subagents", web: "instructions",
        terms: [
          "AGENTS.md", "Global instructions", "System prompt", "Rules", "Prompt", "Agents", "Subagents", "Councils",
          "Best of N",
        ]
      ) {
        InstructionsView().modifier(SettingsHeadingAbove())
      },
      pages.memory { MemoryView() },
      renamed(pages.providers { ModelProvidersView(logins: self.logins) }, "Providers"),
    ]

    if logins.status.value == nil || logins.status.value?.images != nil,
      let section = SettingsSection.find("image-generation")
    {
      rows.append(
        SettingsRow(section: section) {
          ImageGenerationView(logins: self.logins)
        })
    }

    rows.append(
      SettingsRow(
        "Tools, skills and MCP", web: "tools", value: pages.mcpServersOff,
        terms: [
          "Tools", "Skills", "MCP", "MCP clients", "mcp.json", "Turn off", "Slash only", "Web search",
          "Reading web pages", "Brave", "Firecrawl",
        ]
      ) {
        McpServersView(store: self.store).modifier(SettingsHeadingAbove())
      })

    return rows
  }

  private func work(_ pages: SettingsPages) -> [SettingsRow] {
    var rows: [SettingsRow] = [
      pages.workflow { WorkflowView(store: self.store) },
      SettingsRow(
        "Workflow stages", web: "stages",
        terms: [
          "Stages", "Prompts", "Instructions", "Skills", "Validation", "Commands", "Pull requests", "Drafts",
          "Jira",
          "Import", "Export", "Pipeline", "Read-only",
        ]
      ) {
        WorkflowStagesEditor(store: self.store).modifier(SettingsHeadingAbove())
      },
      pages.projects(terms: ["Clone directory", "Worktrees"]) { ProjectSettingsView(store: self.store) },
    ]

    if let section = SettingsSection.find("github") {
      rows.append(
        SettingsRow(section: section) {
          GithubSettingsView(store: self.store)
        })
    }

    if let section = SettingsSection.find("jira") {
      let boardName = store.value(.jiraBoard)?["name"]?.string ?? ""

      rows.append(
        SettingsRow(section: section, value: boardName) {
          JiraSettingsView(store: self.store)
        })
    }

    return rows
  }

  private func renamed(_ row: SettingsRow, _ title: String) -> SettingsRow {
    SettingsRow(
      title, row.icon, brandMark: row.brandMark, value: row.value, terms: row.terms + [row.title],
      destination: row.destination)
  }

  private func headedAbove(_ row: SettingsRow) -> SettingsRow {
    guard row.page == nil else { return row }

    return SettingsRow(row.title, row.icon, value: row.value, terms: row.terms) {
      row.destination().modifier(SettingsHeadingAbove())
    }
  }

  private func connections(_ pages: SettingsPages) -> [SettingsRow] {
    var rows: [SettingsRow] = [
      SettingsRow(
        "Instances", web: "instances",
        terms: SettingsSearch.linkedTerms + [
          "Switcher", "Link", "Badge", "Sync", "Share on this network", "Add a phone", "LAN", "Linked Visors",
        ]
      ) {
        InstancesView(store: self.store)
      },
      SettingsRow(
        "Browser", web: "browser",
        terms: [
          "Chrome", "DevTools", "CDP", "Debugging address", "Extensions", "uBlock Origin", "Ad blocker", "React",
          "Search engine", "Suggestions", "New tab", "Start page", "Sections",
        ] + SearchEngine.all.map(\.name) + NewTab.standard.map(\.id.words.name)
      ) {
        BrowserSettingsView(store: self.store)
      },
      SettingsRow("Browser extension", web: "browser-extension", terms: ["Chrome", "Connection code", "Captures"]) {
        BrowserExtensionView()
      },
    ]

    if let section = SettingsSection.find("frame") {
      rows.append(
        SettingsRow(section: section) {
          FrameSettingsPage()
        })
    }

    if let section = SettingsSection.find("home-lab") { rows.append(SettingsRow(section: section) { HomeLabView() }) }

    return rows
  }

  private var thisMac: [SettingsRow] {
    [
      SettingsRow(
        "Permissions", web: "mac-permissions",
        terms: [
          "Privacy", "Security", "System Settings", "Accessibility", "Screen Recording", "Full Disk Access",
          "App Management", "Local Network", "Microphone", "Speech Recognition", "Notifications",
        ]
      ) {
        PermissionsList()
      },
      SettingsRow(
        "Simulators", web: "devices",
        terms: ["Simulators and emulators", "Xcode", "Android SDK", "Emulator", "Devices"]
      ) {
        SimulatorsPane()
      },
      SettingsRow(
        "Storage", web: "storage",
        terms: ["Disk", "Space", "Size", "Database", "Archived chats", "Screenshots", "Keep screenshots", "Free up"]
      ) {
        StorageView(store: self.store)
      },
    ]
  }

  private func advanced(_ pages: SettingsPages) -> [SettingsRow] {
    [
      SettingsRow("Backups", web: "backups", terms: ["Backup", "Restore", "Back up now", "Before updates", "Snapshot"])
      {
        BackupsView()
      },
      SettingsRow(
        "Advanced", web: "advanced",
        terms: [
          "Orchestrator", "Runs", "Split", "Ports", "Port range", "Network", "Listen address",
          "Browser address", "Updates", "New version", "Release",
        ]
      ) {
        AdvancedView(store: self.store)
      },
      pages.errorReports,
    ]
  }
}
