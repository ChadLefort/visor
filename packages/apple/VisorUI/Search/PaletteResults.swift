import SwiftUI
import VisorKit

struct PaletteEntry: Identifiable {
  let id: String
  let label: String
  var litLabel: AttributedString?
  var detail: String?
  var matched = false
  var instance: LinkMember?
  var mark: PaletteMark?
  let run: () -> Void
}

enum PaletteMark {
  case symbol(String)
  case status(Ticket)
  case brand(BrandMark)
  case project(Project)
}

struct PaletteSection {
  enum Kind {
    case recentChats, chats, tickets, linked, archived, projects, thisChat, thisConversation, actions, places, jira
    case github

    var title: String {
      switch self {
      case .recentChats: "Recent chats"
      case .chats: "Chats"
      case .tickets: "Tickets"
      case .linked: "Linked"
      case .archived: "Archived"
      case .projects: "Projects"
      case .thisChat: "This chat"
      case .thisConversation: "This conversation"
      case .actions: "Actions"
      case .places: "Go to"
      case .jira: "Jira"
      case .github: "GitHub"
      }
    }
  }

  let kind: Kind
  let entries: [PaletteEntry]
  var note: String?

  var title: String { kind.title }
}

@Observable @MainActor
final class PaletteSearch {
  let archived = Resource<[Ticket]>()
  let issues = Resource<[JiraIssue]>()
  let pulls = Resource<[PullResult]>()
  private(set) var revision = 0
  private var answered: String?

  func searching(_ query: String) -> Bool { answered != LinkSearch.term(query) }

  func run(_ query: String, app: AppModel) async {
    answered = nil

    async let archive: Void = search(archived, query, on: true, app) {
      try await ChatsService.archived(matching: $1).run(on: $0)
    }
    async let jira: Void = search(issues, query, on: app.reachable(.jira), app) { _, text in
      try await app.queries.fetch(JiraService.search(text))
    }
    async let github: Void = search(pulls, query, on: app.reachable(.github), app) {
      try await $0.get(LinkSearch.PullSource.search($1).path, as: [PullResult].self)
    }

    _ = await (archive, jira, github)

    if !Task.isCancelled { answered = LinkSearch.term(query) }
  }

  private func search<Found>(
    _ found: Resource<[Found]>, _ query: String, on: Bool, _ app: AppModel,
    _ read: (VisorClient, String) async throws -> [Found]
  ) async {
    let term = LinkSearch.term(query)

    guard on, !term.isEmpty else {
      if found.value?.isEmpty == false || found.problem != nil {
        found.set([])
        revision += 1
      }

      return
    }

    await found.load(after: LinkSearch.pause, app.client) { try await read($0, term) }

    if !Task.isCancelled { revision += 1 }
  }
}

struct PaletteResults {
  let app: AppModel
  let query: String
  let search: PaletteSearch
  var preSortedOpen: [Ticket]?
  var only: Set<PaletteSection.Kind>?

  var sections: [PaletteSection] {
    let typed = query.trimmingCharacters(in: .whitespaces)
    let hasQuery = !typed.isEmpty
    let open = preSortedOpen ?? (app.dashboard?.conversations ?? []).filter { !$0.isArchived }.newestFirst
    var chats: [PaletteEntry] = []
    var tickets: [PaletteEntry] = []

    for item in open {
      if item.isChat {
        chats.append(
          PaletteEntry(
            id: "chat:\(item.key)", label: item.summary, detail: app.project(at: item.repository)?.name ?? "Chat",
            mark: .status(item)
          ) {
            app.showConversation(item.key)
          })
      } else {
        tickets.append(
          PaletteEntry(
            id: "ticket:\(item.key)", label: item.summary, detail: item.shownKey, mark: .status(item)
          ) {
            app.showConversation(item.key)
          })
      }
    }

    // oxlint-disable-next-line visor/comments -- Jira and GitHub searches answer slower than local ones
    // Jira and GitHub answer last, so they go below and the rows above don't move when they arrive.
    let all: [PaletteSection?] =
      hasQuery
      ? [
        section(.chats, chats), section(.tickets, tickets), section(.linked, linked),
        section(.archived, archivedEntries), section(.projects, projects), openConversation,
        section(.actions, actions), section(.places, places),
        section(.jira, issueEntries, note: search.issues.problem),
        section(.github, pullEntries, note: search.pulls.problem),
      ]
      : [
        section(.recentChats, Array(chats.prefix(3))), openConversation, section(.actions, actions),
        section(.places, places), section(.tickets, tickets), section(.projects, projects),
      ]

    return all.compactMap { section in
      guard let section else { return nil }

      let shown: [PaletteEntry]

      if hasQuery {
        shown = section.entries.compactMap { entry in
          guard Self.matches(entry, typed: typed) else { return nil }

          var highlighted = entry
          highlighted.litLabel = Self.lit(entry.label, matching: typed)

          return highlighted
        }
      } else {
        shown = section.entries
      }

      return shown.isEmpty && section.note == nil
        ? nil : PaletteSection(kind: section.kind, entries: shown, note: section.note)
    }
  }

  private var openConversation: PaletteSection? {
    guard case .conversation(let key)? = app.path.last, let item = app.conversation(key) else { return nil }

    return section(item.isChat ? .thisChat : .thisConversation, PaletteEntry.actions(for: item, app: app))
  }

  private func section(
    _ kind: PaletteSection.Kind, _ entries: @autoclosure () -> [PaletteEntry], note: String? = nil
  )
    -> PaletteSection?
  {
    guard only?.contains(kind) != false else { return nil }

    return PaletteSection(kind: kind, entries: entries(), note: note)
  }

  private var issueEntries: [PaletteEntry] {
    (search.issues.value ?? []).map { issue in
      PaletteEntry(
        id: "jira:\(issue.key)", label: issue.summary, detail: issue.key, matched: true, mark: .brand(.jira)
      ) {
        app.show([.jira, .jiraIssue(issue.key)])
      }
    }
  }

  private var pullEntries: [PaletteEntry] {
    (search.pulls.value ?? []).map { pull in
      PaletteEntry(
        id: "github:\(pull.url)", label: pull.title, detail: pull.name, matched: true, mark: .brand(.github)
      ) {
        app.show([.github, .pull(pull.repository, pull.number)])
      }
    }
  }

  private var linked: [PaletteEntry] {
    app.group.now.flatMap { now in
      now.items.map { item in
        PaletteEntry(
          id: "linked:\(now.instance.url):\(item.key)", label: item.summary, detail: now.instance.name,
          instance: now.instance
        ) {
          app.show([app.route(to: item, on: now.instance)])
        }
      }
    }
  }

  private var archivedEntries: [PaletteEntry] {
    (search.archived.problem == nil ? search.archived.value ?? [] : []).map { item in
      PaletteEntry(
        id: "archived:\(item.key)", label: item.summary, detail: item.shownKey ?? "Archived",
        matched: true, mark: .symbol("archivebox")
      ) {
        app.showConversation(item.key)
      }
    }
  }

  private var projects: [PaletteEntry] {
    (app.dashboard?.projects ?? []).map { project in
      PaletteEntry(
        id: "project:\(project.path)", label: "New chat in \(project.name)", detail: "Project",
        mark: .project(project)
      ) {
        app.newChat(NewChatRequest(directory: project))
      }
    }
  }

  private var actions: [PaletteEntry] {
    [
      PaletteEntry(id: "new-chat", label: "New chat", mark: .symbol("square.and.pencil")) {
        app.compose = NewChatRequest()
      }
    ] + panes + [
      PaletteEntry(id: "ask-visor", label: "Ask Visor", detail: "Voice", mark: .symbol("waveform")) {
        app.openMascot()
      }
    ]
      + (app.reachable(.sites)
        ? [
          PaletteEntry(id: "new-page", label: "New page", detail: "Browser", mark: .symbol("globe")) {
            app.openNewPage()
          }
        ] : [])
  }

  #if os(iOS)
    private var panes: [PaletteEntry] {
      guard app.panes.canAdd else { return [] }

      return [PaletteEntry(id: "new-pane", label: "New pane", mark: .symbol("rectangle.split.1x2")) { app.newPane() }]
    }
  #else
    private var panes: [PaletteEntry] { [] }
  #endif

  private var places: [PaletteEntry] {
    var entries = Place.allCases.filter(app.reachable).map { place in
      PaletteEntry(
        id: place.rawValue, label: place.title, detail: detail(place),
        mark: place.mark.map(PaletteMark.brand) ?? .symbol(place.symbol)
      ) {
        app.show(place.path)
      }
    }

    entries += [
      PaletteEntry(id: "archived", label: "Archived", mark: .symbol("archivebox")) {
        app.show([.chats, .archived])
      },
      PaletteEntry(id: "settings", label: "Settings", mark: .symbol("gearshape")) { app.show([.settings]) },
    ]

    for instance in app.group.link?.others ?? [] {
      entries.append(
        PaletteEntry(
          id: "instance:\(instance.url)", label: instance.name, detail: "Linked",
          instance: instance
        ) {
          Task { await app.switchTo(instance) }
        })
    }

    return entries
  }

  private func detail(_ place: Place) -> String? {
    switch place {
    case .needs: app.live.needs.rows.isEmpty ? nil : "\(app.live.needs.rows.count)"
    default: place.caption
    }
  }

  // MARK: Matching

  private static func matches(_ entry: PaletteEntry, typed: String) -> Bool {
    entry.matched || entry.label.localizedStandardContains(typed)
      || entry.detail?.localizedStandardContains(typed) == true
  }

  static func lit(_ text: String, matching typed: String) -> AttributedString {
    var shown = AttributedString(text)

    if !typed.isEmpty, let range = shown.range(of: typed, options: .caseInsensitive) {
      shown[range].foregroundColor = Palette.accent
    }

    return shown
  }

  func lit(_ text: String) -> AttributedString {
    Self.lit(text, matching: query.trimmingCharacters(in: .whitespaces))
  }
}
