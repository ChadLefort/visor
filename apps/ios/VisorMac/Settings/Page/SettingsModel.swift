import Foundation
import Observation
import SwiftUI
import VisorKit

@Observable
final class SettingsModel {
  static let account = "Account"
  private static let pageKey = "settings.page"

  let store = SettingsStore()
  let voices = Resource<[SpeechVoice]>()
  let logins = ModelLogins()
  var query = ""
  var page: String { didSet { UserDefaults.standard.set(page, forKey: Self.pageKey) } }

  init() { page = UserDefaults.standard.string(forKey: Self.pageKey) ?? Self.account }

  func shown(in groups: [SettingsGroup]) -> SettingsRow? {
    groups.lazy.flatMap(\.rows).first { $0.id == page } ?? groups.first?.rows.first
  }

  func pages(_ app: AppModel) -> SettingsPages {
    SettingsPages(app: app, store: store, voices: voices, logins: logins)
  }

  func groups(_ app: AppModel) -> [SettingsGroup] {
    let pages = pages(app)

    return [
      SettingsGroup(title: "General", rows: general(pages, app: app)),
      SettingsGroup(title: "AI", rows: ai(pages)),
      SettingsGroup(
        title: "Work",
        rows: [
          pages.workflow,
          SettingsRow(
            "Workflow stages", "list.bullet.indent",
            terms: [
              "Stages", "Prompts", "Instructions", "Skills", "Validation", "Commands", "Pull requests", "Drafts",
              "Jira",
              "Import", "Export", "Pipeline", "Read-only",
            ]
          ) {
            WorkflowStagesEditor(store: self.store).modifier(SettingsHeadingAbove())
          },
          pages.projects,
        ]),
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
        Self.account, "person.crop.circle", value: app.owner?.name ?? "",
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
        "Appearance", "paintpalette", value: ThemeStore.shared.theme.name,
        terms: [
          "Themes", "Colors", "Dark", "Light", "Window", "Opacity", "Glass", "Transparency", "Blur",
          "Messages on opposite sides", "Bubbles", "Chat layout", "Show thinking", "Reasoning",
        ]
      ) {
        AppearanceView(store: self.store)
      },
      SettingsRow(
        "Keyboard", "keyboard", value: Keyboard.shared.preferences.vim ? "Vim" : "",
        terms: ["Shortcuts", "Key bindings", "Keybindings", "Vim", "Leader", "Space", "hjkl"]
      ) {
        KeyBindingsEditor()
      },
      SettingsRow(
        "Editor", "chevron.left.forwardslash.chevron.right",
        terms: [
          "Code", "Edit files in Visor", "Format on save", "Autosave", "Copilot", "Copilot suggestions",
          "Word wrap", "Relative line numbers", "Indent guides", "Breadcrumbs", "Languages", "Indent",
          "Vim mappings", "VS Code", "Zed", "Neovim", "Finder", "SSH", "Open in editor", "Preferred editor",
        ]
      ) {
        EditorSettingsView(store: self.store)
      },
      SettingsRow(
        "Notifications", "bell",
        terms: ["Push", "Bell", "Alerts", "Reminders", "Event reminders", "Todo reminders", "Devices", "iPhone"]
      ) {
        NotificationsView(store: self.store)
      },
      pages.calendars,
      SettingsRow(
        "Sidebar", "sidebar.left", value: off == 0 ? "" : "\(off) off",
        terms: ["Rail", "Divider", "Order", "Features", "Turn off", "Hide"]
      ) {
        SidebarSettingsView(store: self.store)
      },
    ]
  }

  private func ai(_ pages: SettingsPages) -> [SettingsRow] {
    [
      pages.models,
      SettingsRow(
        "Instructions and subagents", "text.document",
        terms: [
          "AGENTS.md", "Global instructions", "System prompt", "Rules", "Prompt", "Agents", "Subagents", "Councils",
          "Best of N",
        ]
      ) {
        InstructionsView().modifier(SettingsHeadingAbove())
      },
      pages.memory,
      renamed(pages.providers, "Providers"),
      SettingsRow(
        "Tools, skills and MCP", "wrench.and.screwdriver", value: pages.mcpServersOff,
        terms: [
          "Tools", "Skills", "MCP", "MCP clients", "mcp.json", "Turn off", "Slash only", "Web search",
          "Reading web pages", "Brave", "Firecrawl",
        ]
      ) {
        McpServersView(store: self.store).modifier(SettingsHeadingAbove())
      },
    ]
  }

  private func renamed(_ row: SettingsRow, _ title: String) -> SettingsRow {
    SettingsRow(title, row.icon, value: row.value, terms: row.terms + [row.title], destination: row.destination)
  }

  private func headedAbove(_ row: SettingsRow) -> SettingsRow {
    guard row.page == nil else { return row }

    return SettingsRow(row.title, row.icon, value: row.value, terms: row.terms) {
      row.destination().modifier(SettingsHeadingAbove())
    }
  }

  private func connections(_ pages: SettingsPages) -> [SettingsRow] {
    [
      SettingsRow(
        "Instances", "link",
        terms: SettingsSearch.linkedTerms + [
          "Switcher", "Link", "Badge", "Sync", "Share on this network", "Add a phone", "LAN", "Linked Visors",
        ]
      ) {
        InstancesView(linked: pages.linkedRows(""))
      },
      SettingsRow(
        "Browser", "safari",
        terms: ["Chrome", "DevTools", "CDP", "Debugging address"]
      ) {
        BrowserSettingsView(store: self.store)
      },
      SettingsRow("Browser extension", "puzzlepiece.extension", terms: ["Chrome", "Connection code", "Captures"]) {
        BrowserExtensionView()
      },
    ]
  }

  private var thisMac: [SettingsRow] {
    [
      SettingsRow("Background", "power", terms: ["Open at login", "Start Visor when you log in", "Login", "Startup"]) {
        BackgroundView()
      },
      SettingsRow(
        "Permissions", "checkmark.shield",
        terms: [
          "Privacy", "Security", "System Settings", "Accessibility", "Full Disk Access", "App Management",
          "Local Network", "Microphone", "Speech Recognition", "Notifications",
        ]
      ) {
        PermissionsList()
      },
      SettingsRow(
        "Simulators", "iphone", terms: ["Simulators and emulators", "Xcode", "Android SDK", "Emulator", "Devices"]
      ) {
        SimulatorsPane()
      },
    ]
  }

  private func advanced(_ pages: SettingsPages) -> [SettingsRow] {
    [
      SettingsRow("Backups", "archivebox", terms: ["Backup", "Restore", "Back up now", "Before updates", "Snapshot"]) {
        BackupsView()
      },
      SettingsRow(
        "Advanced", "slider.horizontal.3", terms: ["Orchestrator", "Runs", "Split", "Ports", "Port range", "Network"]
      ) {
        AdvancedView(store: self.store)
      },
      pages.errorReports,
    ]
  }
}
