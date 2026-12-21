import SwiftUI
import VisorKit

struct PanePickerEntry: Identifiable {
  enum Mark {
    case icon(Image)
    case status(Ticket)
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

  var id: String { title }
}

struct PanePickerSource {
  static let places = "Places"
  static let recentRows = 6
  private static let kept: Set<String> = ["Chats", "Tickets", "Archived", "Go to", "Jira", "GitHub"]

  let app: AppModel
  let pane: PaneModel
  let query: String
  let search: PaletteSearch
  let detached: [PaneShell]

  var sections: [PanePickerSection] {
    guard !query.isEmpty else {
      return [
        PanePickerSection(title: Self.places, entries: picks),
        PanePickerSection(title: "Recent", entries: recent),
        PanePickerSection(title: "Detached terminals", entries: shells),
      ]
      .filter { !$0.entries.isEmpty }
    }

    let found = PaletteResults(app: app, query: query, search: search).sections
      .filter { Self.kept.contains($0.title) }
      .map { PanePickerSection(title: $0.title, entries: $0.entries.filter(goes).map(entry), note: $0.note) }
    let own = [
      PanePickerSection(title: Self.places, entries: picks.filter { $0.title.localizedStandardContains(query) }),
      PanePickerSection(title: "Projects", entries: projects),
    ]

    return ([own[0]] + found + [own[1]]).filter { !$0.entries.isEmpty || $0.note != nil }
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
    let showing = Set(store.models.values.compactMap { app.pages(in: $0).last.flatMap(PaneRoutes.path) })
    let chats = (app.dashboard?.conversations ?? []).filter { !$0.isArchived }.newestFirst
      .compactMap { app.recent(.conversation($0.key)) }
    var seen = showing

    return (PaneRecents.shared.items + chats).filter { seen.insert($0.path).inserted }.prefix(Self.recentRows)
      .map { recent in
        let route = PaneRoutes.route(recent.path)
        let live = route.flatMap { app.recent($0) }

        return PanePickerEntry(
          id: "recent:\(recent.path)", title: live?.title ?? recent.title, kind: recent.kind,
          mark: .icon(route?.paneIcon ?? Image(systemName: "doc"))
        ) {
          app.show(PaneRoutes.pages(recent.path, app: app))
        }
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

  private var projects: [PanePickerEntry] {
    (app.dashboard?.projects ?? []).filter { $0.name.localizedStandardContains(query) }.flatMap { project in
      [
        PanePickerEntry(
          id: "project:\(project.path)", title: "New chat in \(project.name)", kind: "Project",
          mark: .icon(Image(systemName: "folder"))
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
      case nil: .icon(Image(systemName: "arrow.up.forward"))
      }

    return PanePickerEntry(id: found.id, title: found.label, kind: found.detail, mark: mark, open: found.run)
  }

  private func offered(_ pick: PanePick) -> Bool {
    switch pick {
    case .chat: true
    case .terminal: app.client != nil
    default: pick.place.map(app.tabs.contains) ?? false
    }
  }

  private func open(_ pick: PanePick) {
    let store = PaneStore.shared

    switch pick {
    case .chat: pane.showNewChat()
    case .terminal: store.openTerminal(in: pane.id)
    default: store.fill(pane.id, with: pick.place?.path ?? [])
    }
  }
}
