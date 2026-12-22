import SwiftUI
import VisorKit

struct PanePickerEntry: Identifiable {
  enum Mark {
    case icon(Image)
    case status(Ticket)
    case project(Project)
  }

  let id: String
  let title: String
  var kind: String?
  let mark: Mark
  var digit: String?
  var offered = true
  var end: (() async -> Void)?
  let open: () -> Void
}

struct PanePickerSection: Identifiable {
  let title: String
  let entries: [PanePickerEntry]
  var note: String?
  var rex: [RexPickerGroup] = []

  var id: String { title }
}

struct PanePickerSource {
  static let places = "Places"
  static let rexTitle = "Rex"
  static let recentRows = 6
  private static let kept: Set<String> = ["Chats", "Tickets", "Archived", "Go to", "Jira", "GitHub"]

  let app: AppModel
  let pane: PaneModel
  let query: String
  let search: PaletteSearch
  let detached: [PaneShell]
  let machines: [MacRexMachine]

  var sections: [PanePickerSection] {
    let rexSection = rexSection

    guard !query.isEmpty else {
      return [
        PanePickerSection(title: Self.places, entries: picks),
        rexSection,
        PanePickerSection(title: "Recent", entries: recent),
        PanePickerSection(title: "Detached terminals", entries: shells),
      ]
      .filter { !$0.entries.isEmpty || !$0.rex.isEmpty }
    }

    let found = PaletteResults(app: app, query: query, search: search).sections
      .filter { Self.kept.contains($0.title) }
      .map { PanePickerSection(title: $0.title, entries: $0.entries.filter(goes).map(entry), note: $0.note) }
    let own = [
      PanePickerSection(title: Self.places, entries: picks.filter { $0.title.localizedStandardContains(query) }),
      rexSection,
      PanePickerSection(title: "Projects", entries: projects),
    ]

    return ([own[0], own[1]] + found + [own[2]]).filter { !$0.entries.isEmpty || !$0.rex.isEmpty || $0.note != nil }
  }

  private var picks: [PanePickerEntry] {
    PanePick.allCases.map { pick in
      PanePickerEntry(
        id: "pick:\(pick.id)", title: pick.title, mark: .icon(pick.icon), digit: pick.digit, offered: offered(pick)
      ) {
        open(pick)
      }
    }
  }

  private var recent: [PanePickerEntry] {
    let store = PaneStore.shared
    let visible = store.shown.panes + store.floating.map(\.pane)
    let showing = Set(
      visible.compactMap { store.models[$0] }.compactMap { app.pages(in: $0).last.flatMap(PaneRoutes.path) })
    var seen = showing
    var rows = Array(PaneRecents.shared.items.filter { seen.insert($0.path).inserted }.prefix(Self.recentRows))

    if rows.count < Self.recentRows {
      for chat in (app.dashboard?.conversations ?? []).filter({ !$0.isArchived }).newestFirst {
        guard let recent = app.recent(.conversation(chat.key)), seen.insert(recent.path).inserted else { continue }

        rows.append(recent)

        if rows.count == Self.recentRows { break }
      }
    }

    return rows.map { recent in
      let route = PaneRoutes.route(recent.path)
      let live = route.flatMap { app.recent($0) }

      return PanePickerEntry(
        id: "recent:\(recent.path)", title: live?.title ?? recent.title, kind: recent.kind,
        mark: .icon(Self.icon(for: route))
      ) {
        let pages = Self.pages(for: recent.path, route: route, app: app)

        if !pages.isEmpty { PaneStore.shared.fill(pane.id, with: pages) }
      }
    }
  }

  private static func icon(for route: Route?) -> Image {
    if let icon = route?.paneIcon { return icon }

    switch route {
    case .editor: return Place.code.paneIcon
    case .site: return Place.sites.paneIcon
    default: return Image(systemName: "doc")
    }
  }

  private static func pages(for path: String, route: Route?, app: AppModel) -> [Route] {
    let pages = PaneRoutes.pages(path, app: app)

    if !pages.isEmpty { return pages }

    guard let route else { return [] }

    switch route {
    case .editor: return [.code, route]
    case .site: return [.sites, route]
    default: return []
    }
  }

  private var shells: [PanePickerEntry] {
    detached.map { shell in
      PanePickerEntry(
        id: "shell:\(shell.id)", title: shell.program.isEmpty ? "Shell" : shell.program,
        kind: TerminalPaneModel.short(shell.folder), mark: .icon(PanePick.terminal.icon),
        end: { await PaneStore.shared.endShell(shell.id) }
      ) {
        pane.show(TerminalPaneModel(shell: shell.id))
      }
    }
  }

  private var rexSection: PanePickerSection {
    let groups = rexGroups

    return PanePickerSection(title: Self.rexTitle, entries: groups.flatMap(\.entries), rex: groups)
  }

  private var rexGroups: [RexPickerGroup] {
    let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
    let wantsAll = trimmed.isEmpty || "rex".localizedStandardContains(trimmed)

    return machines.compactMap { machine -> RexPickerGroup? in
      let machineMatches = wantsAll || machine.name.localizedStandardContains(trimmed)
      let sessionGroups = machine.sessions.compactMap { session -> RexPickerGroup.SessionGroup? in
        let sessionMatches = machineMatches || session.name.localizedStandardContains(trimmed)
        let windows = session.windows.enumerated().compactMap {
          windowIndex, window -> RexPickerGroup.SessionGroup.WindowEntry? in
          guard !window.panes.isEmpty else { return nil }

          let name = window.name(windowIndex + 1)
          let matches =
            sessionMatches || name.localizedStandardContains(trimmed)
            || window.panes.contains { pane in
              pane.label.localizedStandardContains(trimmed)
                || (pane.program?.localizedStandardContains(trimmed) == true)
            }

          guard matches else { return nil }

          let entry = PanePickerEntry(
            id: "rex:\(machine.id):\(session.id):\(window.id)", title: name, kind: window.paneCount,
            mark: .icon(PanePick.terminal.icon)
          ) {
            pane.show(RexWindowPaneModel(machine: machine.member?.url, session: session.id, window: window.id))
          }

          return RexPickerGroup.SessionGroup.WindowEntry(entry: entry, window: window, name: name)
        }

        guard !windows.isEmpty || sessionMatches else { return nil }

        return RexPickerGroup.SessionGroup(session: session, windows: windows)
      }

      guard !sessionGroups.isEmpty || machineMatches else { return nil }

      return RexPickerGroup(machine: machine, sessions: sessionGroups)
    }
  }

  private var projects: [PanePickerEntry] {
    (app.dashboard?.projects ?? []).filter { $0.name.localizedStandardContains(query) }.flatMap { project in
      [
        PanePickerEntry(
          id: "project:\(project.path)", title: "New chat in \(project.name)", kind: "Project",
          mark: .project(project)
        ) {
          pane.showNewChat(NewChatRequest(directory: project))
        },
        PanePickerEntry(
          id: "terminal:\(project.path)", title: "Terminal in \(project.name)", kind: "Project",
          mark: .icon(PanePick.terminal.icon), offered: app.client != nil
        ) {
          pane.show(TerminalPaneModel(in: .folder(project.path)))
        },
      ]
    }
  }

  private func goes(_ entry: PaletteEntry) -> Bool {
    entry.instance == nil && entry.id != "settings" && PanePick(rawValue: entry.id) == nil
  }

  private func entry(_ found: PaletteEntry) -> PanePickerEntry {
    let mark: PanePickerEntry.Mark =
      switch found.mark {
      case .status(let ticket): .status(ticket)
      case .brand(let brand): .icon(brand.image.renderingMode(.template))
      case .symbol(let symbol): .icon(Image(systemName: symbol))
      case .project(let project): .project(project)
      case nil: .icon(Image(systemName: "arrow.up.forward"))
      }

    return PanePickerEntry(id: found.id, title: found.label, kind: found.detail, mark: mark, open: found.run)
  }

  private func offered(_ pick: PanePick) -> Bool {
    switch pick {
    case .chat: true
    case .terminal, .device: app.client != nil
    case .sites: app.client != nil
    default: pick.place.map(app.tabs.contains) ?? false
    }
  }

  private func open(_ pick: PanePick) {
    let store = PaneStore.shared

    switch pick {
    case .chat: pane.showNewChat()
    case .terminal: store.openTerminal(in: pane.id)
    case .sites: pane.show(BrowserPaneModel())
    case .device: pane.show(DevicePaneModel())
    default: store.fill(pane.id, with: pick.place?.path ?? [])
    }
  }
}
