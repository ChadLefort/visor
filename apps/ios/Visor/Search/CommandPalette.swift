import SwiftUI
import VisorKit

/// The command palette, as the web's: jump to any place, conversation or linked instance, run an
/// action, or start a chat in a project. Typing searches archived conversations too. It opens from
/// every screen's toolbar, the sidebar, ⌘K on a keyboard and `visor://search`.
struct CommandPalette: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  @State private var query = ""
  @State private var scope = Scope.all
  @State private var archived: [Ticket] = []

  enum Scope: String, CaseIterable {
    case all = "All"
    case chats = "Chats"
    case tickets = "Tickets"
    case actions = "Actions"
  }

  struct Entry: Identifiable {
    let id: String
    let label: String
    var detail: String?
    let symbol: String
    let tint: Color
    /// A brand's mark from the asset catalog in place of the symbol.
    var mark: String?
    let run: () -> Void
  }

  var body: some View {
    NavigationStack {
      List {
        ForEach(sections, id: \.title) { section in
          Section(section.title) {
            ForEach(section.entries) { entry in
              Button {
                dismiss()
                entry.run()
              } label: {
                row(entry)
              }
            }
          }
          .listRowBackground(Palette.panel)
        }
      }
      .scrollContentBackground(.hidden)
      .background(Palette.bg)
      .navigationTitle("Go to")
      .navigationBarTitleDisplayMode(.inline)
      .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search or jump to")
      .searchScopes($scope, activation: .onSearchPresentation) {
        ForEach(Scope.allCases, id: \.self) { Text($0.rawValue).tag($0) }
      }
      .toolbar { ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } } }
      .overlay {
        if sections.isEmpty {
          ContentUnavailableView.search(text: query)
        }
      }
    }
    .presentationDetents([.large])
    .presentationDragIndicator(.visible)
    // Archived conversations come from the server once something is typed, a moment after typing stops.
    .task(id: query) {
      let typed = query.trimmingCharacters(in: .whitespaces)

      guard typed.count > 1 else {
        archived = []
        return
      }

      try? await Task.sleep(for: .milliseconds(250))

      guard !Task.isCancelled, let client = app.client else { return }

      nonisolated struct Page: Decodable { let items: [Ticket] }

      let escaped = typed.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? typed

      archived = (try? await client.get("/api/conversations/archived?q=\(escaped)", as: Page.self))?.items ?? []
    }
  }

  private func row(_ entry: Entry) -> some View {
    HStack(spacing: 12) {
      TintedIcon(symbol: entry.symbol, tint: entry.tint, mark: entry.mark)

      Text(lit(entry.label)).foregroundStyle(Palette.text).lineLimit(1)

      Spacer(minLength: 8)

      if let detail = entry.detail {
        Text(detail).font(.mono(12)).foregroundStyle(Palette.dim).lineLimit(1)
      }
    }
  }

  // MARK: Sections

  private var sections: [(title: String, entries: [Entry])] {
    let typed = !query.trimmingCharacters(in: .whitespaces).isEmpty
    let all: [(String, Scope, [Entry])] =
      typed
      ? [
        ("Chats", .chats, chats), ("Tickets", .tickets, tickets), ("Linked", .all, linked),
        ("Archived", .all, archivedEntries), ("Projects", .actions, projects), ("Actions", .actions, actions),
        ("Go to", .actions, places),
      ]
      : [
        ("Recent chats", .chats, Array(chats.prefix(3))), ("Actions", .actions, actions), ("Go to", .actions, places),
        ("Tickets", .tickets, tickets), ("Projects", .actions, projects),
      ]

    return all.compactMap { title, kind, entries in
      let shown = entries.filter { matches($0) }

      guard !shown.isEmpty, scope == .all || kind == scope || (kind == .all && scope != .actions) else { return nil }

      return (title, shown)
    }
  }

  private var open: [Ticket] {
    (app.dashboard?.conversations ?? []).filter { !$0.isArchived }.sorted { $0.updated > $1.updated }
  }

  private var chats: [Entry] {
    open.filter(\.isChat).map { chat in
      Entry(id: "chat:\(chat.key)", label: chat.summary, detail: "Chat", symbol: "bubble.left", tint: Palette.blue) {
        app.path = [.conversation(chat.key)]
      }
    }
  }

  private var tickets: [Entry] {
    open.filter { !$0.isChat }.map { ticket in
      Entry(
        id: "ticket:\(ticket.key)", label: ticket.summary, detail: ticket.shownKey, symbol: "ticket",
        tint: Palette.yellow
      ) {
        app.path = [.conversation(ticket.key)]
      }
    }
  }

  private var linked: [Entry] {
    app.linkedNow.flatMap { now in
      now.items.map { item in
        Entry(
          id: "linked:\(now.instance.url):\(item.key)", label: item.summary, detail: now.instance.name,
          symbol: "desktopcomputer", tint: Palette.cyan
        ) {
          app.path = []
          app.openLinked(item, on: now.instance)
        }
      }
    }
  }

  private var archivedEntries: [Entry] {
    archived.map { item in
      Entry(
        id: "archived:\(item.key)", label: item.summary, detail: item.shownKey ?? "Archived", symbol: "archivebox",
        tint: Palette.dim
      ) {
        app.path = [.conversation(item.key)]
      }
    }
  }

  private var projects: [Entry] {
    (app.dashboard?.projects ?? []).map { project in
      Entry(
        id: "project:\(project.path)", label: "New chat in \(project.name)", detail: "Project", symbol: "folder",
        tint: Palette.orange
      ) {
        app.path = []
        app.compose = NewChatRequest(folder: project)
      }
    }
  }

  private var actions: [Entry] {
    [
      Entry(id: "new-chat", label: "New chat", symbol: "square.and.pencil", tint: Palette.accent) {
        app.path = []
        app.compose = NewChatRequest()
      },
      Entry(id: "ask-visor", label: "Ask Visor", detail: "Voice", symbol: "waveform", tint: Palette.accent) {
        app.sentinelOpen = true
      },
    ]
  }

  private var places: [Entry] {
    var entries = [
      Entry(id: "home", label: "Home", symbol: "house", tint: Palette.accent) { app.path = [] },
      Entry(
        id: "needs", label: "Needs you", detail: count(app.needRows.count), symbol: "checkmark.shield",
        tint: Palette.yellow
      ) {
        app.path = [.needsYou]
      },
      Entry(id: "work", label: "Work", symbol: "square.grid.2x2", tint: Palette.purple) { app.path = [.work] },
      Entry(id: "chats", label: "Chats", symbol: "bubble.left.and.bubble.right", tint: Palette.blue) {
        app.path = [.chats]
      },
      Entry(id: "terminal", label: "Terminal", detail: "Shells and Rex", symbol: "apple.terminal", tint: Palette.cyan) {
        app.path = [.terminals]
      },
      Entry(id: "archived", label: "Archived", symbol: "archivebox", tint: Palette.dim) {
        app.path = [.chats, .archived]
      },
      Entry(id: "settings", label: "Settings", symbol: "gearshape", tint: Palette.muted) { app.path = [.settings] },
    ]

    if app.githubShown {
      entries.insert(
        Entry(
          id: "github", label: "GitHub", detail: "Pull requests and checks", symbol: "", tint: Palette.text,
          mark: "Provider-Github"
        ) {
          app.path = [.github]
        }, at: 5)
    }

    if app.jiraShown {
      entries.insert(
        Entry(id: "jira", label: "Jira", detail: "The team board", symbol: "rectangle.split.3x1", tint: Palette.blue) {
          app.path = [.jira]
        }, at: 5)
    }

    for instance in app.link?.others ?? [] {
      entries.append(
        Entry(
          id: "instance:\(instance.url)", label: instance.name, detail: "Linked", symbol: "desktopcomputer",
          tint: Palette.cyan
        ) {
          Task { await app.switchTo(instance) }
        })
    }

    return entries
  }

  // MARK: Matching

  private func count(_ value: Int) -> String? { value > 0 ? "\(value)" : nil }

  private func matches(_ entry: Entry) -> Bool {
    let typed = query.trimmingCharacters(in: .whitespaces)

    guard !typed.isEmpty else { return true }

    // Archived entries already matched on the server, by more than their summary.
    return entry.id.hasPrefix("archived:") || entry.label.localizedStandardContains(typed)
      || entry.detail?.localizedStandardContains(typed) == true
  }

  private func lit(_ text: String) -> AttributedString {
    var shown = AttributedString(text)
    let typed = query.trimmingCharacters(in: .whitespaces)

    if !typed.isEmpty, let range = shown.range(of: typed, options: .caseInsensitive) {
      shown[range].foregroundColor = Palette.accent
    }

    return shown
  }
}

/// A chat to start from Home, perhaps in a project, which the palette asks for.
struct NewChatRequest: Equatable {
  var folder: Project?
}

extension View {
  /// The palette's button in a screen's toolbar, so it's a tap away everywhere.
  func paletteButton() -> some View { modifier(PaletteButton()) }
}

private struct PaletteButton: ViewModifier {
  @Environment(AppModel.self) private var app

  func body(content: Content) -> some View {
    content.toolbar {
      // Its own glass, apart from a screen's own buttons, so neither crowds the other.
      ToolbarSpacer(.fixed, placement: .topBarTrailing)
      ToolbarItem(placement: .topBarTrailing) {
        Button("Go to", systemImage: "magnifyingglass") { app.paletteOpen = true }
          .accessibilityIdentifier("palette")
      }
    }
  }
}
