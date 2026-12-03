import SwiftUI
import VisorKit

struct CommandPalette: View {
  @Environment(AppModel.self) private var app
  @State private var query = ""
  @State private var archived = Resource<[Ticket]>()
  @State private var issues = Resource<[JiraIssue]>()
  @State private var pulls = Resource<[PullResult]>()
  @FocusState private var typing: Bool

  struct Entry: Identifiable {
    let id: String
    let label: String
    var detail: String?
    var matched = false
    var instance: LinkMember?
    let run: () -> Void
  }

  var body: some View {
    let sections = sections
    let first = sections.first?.entries.first

    ZStack(alignment: .top) {
      Color.black.opacity(0.25)
        .ignoresSafeArea()
        .onTapGesture { close() }
        .accessibilityLabel("Close Go to")
        .accessibilityAddTraits(.isButton)
        .transition(.opacity)

      VStack(spacing: 0) {
        field(first)

        Rectangle().fill(Palette.borderSubtle).frame(height: 1)

        ViewThatFits(in: .vertical) {
          list(sections, first: first)
          ScrollView { list(sections, first: first) }.scrollDismissesKeyboard(.interactively)
        }
      }
      .background(Palette.panel, in: .rect(cornerRadius: 28))
      .overlay { RoundedRectangle(cornerRadius: 28).strokeBorder(Palette.border) }
      .padding(.horizontal, 12)
      .padding(.top, 8)
      .padding(.bottom, 32)
      .transition(.modifier(active: IslandBubble(grown: false), identity: IslandBubble(grown: true)))
    }
    .onAppear { typing = true }
    .onKeyPress(.escape) {
      close()

      return .handled
    }
    .task(id: query) { await search(archived, on: true) { try await $0.archived(matching: $1) } }
    .task(id: query) { await search(issues, on: app.reachable(.jira)) { try await $0.searchJira($1) } }
    .task(id: query) {
      await search(pulls, on: app.reachable(.github)) {
        try await $0.get(LinkSearch.PullSource.search($1).path, as: [PullResult].self)
      }
    }
  }

  private func search<Found>(
    _ found: Resource<[Found]>, on: Bool, _ read: (VisorClient, String) async throws -> [Found]
  ) async {
    let term = LinkSearch.term(query)

    guard on, !term.isEmpty else { return found.set([]) }

    await found.load(after: LinkSearch.pause, app.client) { try await read($0, term) }
  }

  private func field(_ first: Entry?) -> some View {
    HStack(spacing: 10) {
      Image(systemName: "command").foregroundStyle(Palette.accent).accessibilityHidden(true)

      TextField("Go to a page, chat or ticket", text: $query)
        .focused($typing)
        .textInputAutocapitalization(.never)
        .autocorrectionDisabled()
        .submitLabel(.go)
        .onSubmit { if let first { run(first) } }
        .foregroundStyle(Palette.text)
        .accessibilityAddTraits(.isSearchField)
        .accessibilityIdentifier("palette-field")

      if !query.isEmpty {
        Button("Clear", systemImage: "xmark.circle.fill") { query = "" }
          .labelStyle(.iconOnly)
          .buttonStyle(.plain)
          .foregroundStyle(Palette.dim)
      }

      Button("Close", systemImage: "xmark") { close() }
        .labelStyle(.iconOnly)
        .font(.body.weight(.semibold))
        .foregroundStyle(Palette.text)
        .frame(width: 36, height: 36)
        .background(Palette.panelLight, in: .circle)
        .accessibilityIdentifier("palette-close")
    }
    .padding(.leading, 16)
    .padding(.trailing, 9)
    .frame(height: 54)
  }

  private func list(_ sections: [PaletteSection], first: Entry?) -> some View {
    LazyVStack(alignment: .leading, spacing: 0) {
      if sections.isEmpty {
        Text("Nothing matches \(query)").font(.subheadline).foregroundStyle(Palette.dim)
          .padding(16)
      }

      ForEach(sections, id: \.title) { section in
        Text(section.title).font(.footnote.weight(.semibold)).foregroundStyle(Palette.muted)
          .padding(.horizontal, 16)
          .padding(.top, 12)
          .padding(.bottom, 4)
          .accessibilityAddTraits(.isHeader)

        if let note = section.note {
          Text(note).font(.subheadline).foregroundStyle(Palette.dim)
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
        }

        ForEach(section.entries) { entry in
          Button {
            run(entry)
          } label: {
            row(entry, highlighted: entry.id == first?.id)
          }
          .buttonStyle(.plain)
        }
      }
    }
    .padding(.bottom, 8)
  }

  private func row(_ entry: Entry, highlighted: Bool) -> some View {
    HStack(spacing: 12) {
      if let instance = entry.instance { InstanceBadge(instance: instance, size: 22) }

      Text(lit(entry.label)).foregroundStyle(Palette.text).lineLimit(1)

      Spacer(minLength: 8)

      if let detail = entry.detail {
        Text(detail).font(.mono(12)).foregroundStyle(Palette.dim).lineLimit(1)
      }
    }
    .padding(.horizontal, 16)
    .frame(minHeight: 46)
    .background(highlighted ? Palette.panelLight : .clear)
    .contentShape(.rect)
  }

  private func run(_ entry: Entry) {
    close()
    entry.run()
  }

  private func close() { app.paletteOpen = false }

  // MARK: Sections

  struct PaletteSection {
    let title: String
    let entries: [Entry]
    var note: String?
  }

  private var sections: [PaletteSection] {
    let typed = !query.trimmingCharacters(in: .whitespaces).isEmpty
    // oxlint-disable-next-line visor/comments
    // Jira and GitHub answer last, so they go below and the rows above don't move when they arrive.
    let all: [PaletteSection?] =
      typed
      ? [
        PaletteSection(title: "Chats", entries: chats), PaletteSection(title: "Tickets", entries: tickets),
        PaletteSection(title: "Linked", entries: linked), PaletteSection(title: "Archived", entries: archivedEntries),
        PaletteSection(title: "Projects", entries: projects), openConversation,
        PaletteSection(title: "Actions", entries: actions),
        PaletteSection(title: "Go to", entries: places),
        PaletteSection(title: "Jira", entries: issueEntries, note: issues.problem),
        PaletteSection(title: "GitHub", entries: pullEntries, note: pulls.problem),
      ]
      : [
        PaletteSection(title: "Recent chats", entries: Array(chats.prefix(3))), openConversation,
        PaletteSection(title: "Actions", entries: actions),
        PaletteSection(title: "Go to", entries: places), PaletteSection(title: "Tickets", entries: tickets),
        PaletteSection(title: "Projects", entries: projects),
      ]

    return all.compactMap { section in
      guard let section else { return nil }

      let shown = section.entries.filter { matches($0) }

      return shown.isEmpty && section.note == nil
        ? nil : PaletteSection(title: section.title, entries: shown, note: section.note)
    }
  }

  private var openConversation: PaletteSection? {
    guard case .conversation(let key)? = app.path.last, let item = app.conversation(key) else { return nil }

    return PaletteSection(
      title: item.isChat ? "This chat" : "This conversation", entries: Self.entries(for: item, app: app))
  }

  private var issueEntries: [Entry] {
    (issues.value ?? []).map { issue in
      Entry(id: "jira:\(issue.key)", label: issue.summary, detail: issue.key, matched: true) {
        app.show([.jira, .jiraIssue(issue.key)])
      }
    }
  }

  private var pullEntries: [Entry] {
    (pulls.value ?? []).map { pull in
      Entry(id: "github:\(pull.url)", label: pull.title, detail: pull.name, matched: true) {
        app.show([.github, .pull(pull.repository, pull.number)])
      }
    }
  }

  private var open: [Ticket] {
    (app.dashboard?.conversations ?? []).filter { !$0.isArchived }.newestFirst
  }

  private var chats: [Entry] {
    open.filter(\.isChat).map { chat in
      Entry(id: "chat:\(chat.key)", label: chat.summary, detail: "Chat") {
        app.show([.conversation(chat.key)])
      }
    }
  }

  private var tickets: [Entry] {
    open.filter { !$0.isChat }.map { ticket in
      Entry(
        id: "ticket:\(ticket.key)", label: ticket.summary, detail: ticket.shownKey
      ) {
        app.show([.conversation(ticket.key)])
      }
    }
  }

  private var linked: [Entry] {
    app.group.now.flatMap { now in
      now.items.map { item in
        Entry(
          id: "linked:\(now.instance.url):\(item.key)", label: item.summary, detail: now.instance.name,
          instance: now.instance
        ) {
          app.show([])
          app.openLinked(item, on: now.instance)
        }
      }
    }
  }

  private var archivedEntries: [Entry] {
    (archived.problem == nil ? archived.value ?? [] : []).map { item in
      Entry(
        id: "archived:\(item.key)", label: item.summary, detail: item.shownKey ?? "Archived",
        matched: true
      ) {
        app.show([.conversation(item.key)])
      }
    }
  }

  private var projects: [Entry] {
    (app.dashboard?.projects ?? []).map { project in
      Entry(
        id: "project:\(project.path)", label: "New chat in \(project.name)", detail: "Project"
      ) {
        app.compose = NewChatRequest(directory: project)
      }
    }
  }

  private var actions: [Entry] {
    [
      Entry(id: "new-chat", label: "New chat") {
        app.compose = NewChatRequest()
      },
      Entry(id: "ask-visor", label: "Ask Visor", detail: "Voice") {
        app.openMascot()
      },
    ]
      + (app.reachable(.sites)
        ? [Entry(id: "new-page", label: "New page", detail: "Browser") { app.openNewPage() }] : [])
  }

  private var places: [Entry] {
    var entries = Place.allCases.filter(app.reachable).map { place in
      Entry(
        id: place.rawValue, label: place.title, detail: detail(place)
      ) {
        app.show(place.path)
      }
    }

    entries += [
      Entry(id: "archived", label: "Archived") {
        app.show([.chats, .archived])
      },
      Entry(id: "settings", label: "Settings") { app.show([.settings]) },
    ]

    for instance in app.group.link?.others ?? [] {
      entries.append(
        Entry(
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

  private func matches(_ entry: Entry) -> Bool {
    let typed = query.trimmingCharacters(in: .whitespaces)

    guard !typed.isEmpty else { return true }

    return entry.matched || entry.label.localizedStandardContains(typed)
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
