import SwiftUI
import VisorKit

struct ChatsView: View {
  @Environment(AppModel.self) private var app
  @ShownDashboard private var dashboard
  @State private var query = ""
  @State private var chosen: Set<String> = []
  @State private var showAll = false
  @State private var moves = RowMoves()
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var picked: Set<String> = []
  private var folds = Folds()

  var body: some View {
    let listed = dashboard.map {
      ChatListing(
        moves.shown($0), query: query, chosen: chosen, waiting: app.live.needs.rows.compactMap(\.conversation))
    }
    let sections = listed?.sections
    let empty = sections?.items.isEmpty == true && linkedShown.isEmpty
    let places = sections.map { sections in
      RowPlaces(pinned: sections.pinned.map(\.key), sections: [sections.chats.map(\.key)], moves: moves, app: app)
    }

    ConversationListPage(
      list: .chats, shown: listed?.shown(folds, showAll: showAll) ?? [], picked: $picked, places: places,
      opens: opens
    ) {
      if let sections, let places {
        NeedsYouSection(items: sections.needs, showAll: $showAll, folds: folds) { item in
          ConversationCardRow(item: item) { NeedsYouRowLabel(item: item) }
        }

        if !sections.pinned.isEmpty {
          FoldingSection(
            title: "Pinned", symbol: "pin", key: Folds.pinned, items: sections.pinned, places: places,
            takes: places.pin, folds: folds
          ) {
            row($0)
          }
        }

        if !sections.chats.isEmpty {
          FoldingSection(
            title: "Chats", symbol: Place.chats.symbol, key: ChatListing.chatsKey, items: sections.chats,
            newChat: ("New chat", { app.compose = NewChatRequest() }), places: places, folds: folds
          ) {
            row($0)
          }
        }
      } else {
        ChatGroupsGhost()
      }
    } aside: {
      if let dashboard, let sections {
        ForEach(linkedShown) { now in
          OtherVisorSection(now: now, items: linked(now), folds: folds)
        }

        if !sections.snoozed.isEmpty {
          FoldingSection(
            title: "Snoozed", symbol: "alarm", key: Folds.snoozed, items: sections.snoozed, folds: folds
          ) {
            row($0, status: $0.snoozed.map(ConversationRowLabel.snoozed), icon: "alarm")
          }
        }

        if dashboard.archivedCount > 0 { ArchivedSection(count: dashboard.archivedCount) }
      }
    }
    .ringRefreshable { await app.refresh() }
    .pageTitle("Chats", subtitle: sections.map(Self.subtitle))
    .overlay {
      if empty, !query.isEmpty {
        ContentUnavailableView.search(text: query)
      } else if empty, !chosen.isEmpty {
        ContentUnavailableView {
          Label("No chats match", systemImage: "line.3.horizontal.decrease.circle")
        } actions: {
          Button("Clear filters") { chosen = [] }
        }
      } else if empty {
        NoChats(inWork: chatsInWork)
      }
    }
    .onChange(of: dashboard.map(RowMoves.Ordering.init)) { moves.settle($1) }
    .pageTools {
      // oxlint-disable-next-line visor/comments -- AppKit popovers anchored at the toolbar's trailing edge open past the window
      // The filter before the search field, so its popover opens inside the window rather than past its edge.
      if (listed?.menu ?? []).showsMenu(chosen: chosen) {
        PageTool {
          ConversationFilterMenu(label: "Filter chats", headings: listed?.menu ?? [], chosen: $chosen)
            .buttonStyle(ToolbarButtonStyle(iconOnly: true))
        }
      }

      PageTool { DeskSearchField(prompt: "Search chats", text: $query) }

      PageTool {
        Button("New chat", systemImage: "square.and.pencil") { app.compose = NewChatRequest() }
          .buttonStyle(ToolbarButtonStyle(iconOnly: true))
          .hint("New chat", action: "mac.new-chat")
      }
    }
  }

  private static func subtitle(_ sections: ChatListing.Sections) -> String {
    let open = sections.items.count - sections.snoozed.count

    return open == 1 ? "1 open" : "\(open) open"
  }

  private var opens: [String: () -> Void] {
    var opens: [String: () -> Void] = [:]

    for now in linkedShown {
      for item in linked(now) {
        opens[OtherVisorSection.tag(item, on: now)] = { app.openLinked(item, on: now.instance) }
      }
    }

    return opens
  }

  private var open: [Ticket] { (dashboard?.conversations ?? []).filter { !$0.isArchived } }

  private var linkedShown: [LinkedNow] {
    app.group.now.filter { chosen.isEmpty && (!linked($0).isEmpty || ($0.error != nil && !app.group.quiet($0))) }
  }

  private var chatsInWork: Int {
    let inProjects = Set((dashboard?.projectSections ?? []).flatMap(\.keys))

    return open.filter { $0.isChat && inProjects.contains($0.key) }.count
  }

  private func linked(_ now: LinkedNow) -> [LinkedItem] {
    now.items.filter { query.isEmpty || $0.summary.localizedStandardContains(query) }
  }

  private func row(_ item: Ticket, status: String? = nil, icon: String? = nil) -> some View {
    ConversationCardRow(item: item) {
      ConversationRowLabel(item: item, status: status, icon: icon)
    }
  }
}

struct ChatsGhost: View {
  var body: some View { ConversationListGhost { ChatGroupsGhost() } }
}

private struct ChatGroupsGhost: View {
  @Environment(AppModel.self) private var app
  private var folds = Folds()

  var body: some View { GhostGroups(label: "Loading chats", groups: groups) }

  private var groups: [GhostGroup] {
    guard let dashboard = app.dashboard else {
      return [GhostGroup(title: "Chats", symbol: Place.chats.symbol, items: GhostSamples.tickets)]
    }

    let sections = ChatListing(
      dashboard, query: "", chosen: [], waiting: app.live.needs.rows.compactMap(\.conversation)
    ).sections

    return [
      GhostGroup(needs: sections.needs, folds: folds),
      GhostGroup(
        title: "Pinned", symbol: "pin", items: sections.pinned, open: !folds.contains(Folds.pinned)),
      GhostGroup(
        title: "Chats", symbol: Place.chats.symbol, items: sections.chats, open: !folds.contains(ChatListing.chatsKey)),
      GhostGroup(
        title: "Snoozed", symbol: "alarm", items: sections.snoozed, open: !folds.contains(Folds.snoozed)),
    ].filter { !$0.items.isEmpty }
      + (dashboard.archivedCount > 0 ? [GhostGroup(title: "Archived", symbol: "archivebox", items: [])] : [])
  }
}

/// Archived chats fold open in place under the others, a page at a time, as in the sidebar and on the web.
private struct ArchivedSection: View {
  @Environment(AppModel.self) private var app
  @AppStorage("sidebar.archived.open") private var open = false
  let count: Int

  private var archived: Pages<ArchivedPage> { app.queries[ChatsService.archivedPages()] }

  var body: some View {
    let items = open ? archived.items : []

    GroupHeader(
      title: "Archived", count: count, closed: !open, fold: { withAnimation(.snappy) { open.toggle() } },
      icon: { Image(systemName: "archivebox").font(.system(size: 15)) }
    )
    .cardHeader(open: open && !items.isEmpty)
    .task(id: open) { if open { await archived.watch() } }

    if open {
      CardRows(items: items, continues: !archived.ended || archived.problem != nil) { item in
        ConversationCardRow(item: item) { ArchivedItemLabel(item: item) }
      }

      if !items.isEmpty, !archived.ended || archived.problem != nil {
        ArchivedMoreRow(
          fetching: archived.fetching, problem: archived.problem, ended: archived.ended,
          more: { Task { await archived.more() } }
        )
        .selectionDisabled()
        .cardRow(last: true)
      }
    }
  }
}

private struct OtherVisorSection: View {
  @Environment(AppModel.self) private var app
  @Environment(\.conversationRowMenu) private var menu
  let now: LinkedNow
  let items: [LinkedItem]
  let folds: Folds

  static func tag(_ item: LinkedItem, on now: LinkedNow) -> String { "linked:\(now.instance.url) \(item.key)" }

  var body: some View {
    let instance = now.instance
    let error = now.error.map { [$0] } ?? []

    GroupHeader(
      title: "On \(instance.name)", count: items.count, closed: folds.contains(instance.url),
      fold: { folds.toggle(instance.url) },
      newChat: ("New chat on \(instance.name)", { app.compose = NewChatRequest(instance: instance) })
    ) {
      InstanceBadge(instance: instance, size: 20)
    }
    .cardHeader(open: !folds.contains(instance.url) && !(items.isEmpty && error.isEmpty))

    if !folds.contains(instance.url) {
      ForEach(error, id: \.self) { error in
        Label(error, systemImage: "exclamationmark.triangle")
          .font(.system(size: 13))
          .foregroundStyle(Palette.muted)
          .frame(maxWidth: .infinity, minHeight: ConversationRowLabel.height, alignment: .leading)
          .selectionDisabled()
          .cardRow(last: items.isEmpty)
      }

      ForEach(items) { item in
        LinkedItemRow(item: item)
          .font(.system(size: 13))
          .frame(maxWidth: .infinity, minHeight: ConversationRowLabel.height, alignment: .leading)
          .contentShape(.rect)
          .help(item.summary)
          .itemActions {
            Button("Open on \(instance.name)", systemImage: "arrow.up.forward.app") {
              app.openLinked(item, on: instance)
            }
          }
          .tag(Self.tag(item, on: now))
          .cardRow(last: item.id == items.last?.id, chosen: menu?.picked.contains(Self.tag(item, on: now)) ?? false)
          .opensConversationRow(Self.tag(item, on: now))
      }
    }
  }
}

struct ArchivedView: View {
  @Environment(AppModel.self) private var app
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var picked: Set<String> = []
  @State private var query = ""

  private var trimmed: String { query.trimmingCharacters(in: .whitespacesAndNewlines) }

  private var archived: Pages<ArchivedPage> {
    app.queries[ChatsService.archivedPages(matching: trimmed.isEmpty ? nil : trimmed)]
  }

  var body: some View {
    let items = archived.items

    ConversationListPage(list: .archived, shown: items, picked: $picked) {
      if archived.loading { ArchivedRowsGhost() }

      CardRows(items: items, headed: false) { item in
        ConversationCardRow(item: item) { ArchivedItemLabel(item: item) }
          .onAppear {
            if archived.shouldLoadMore(at: item, in: items) { Task { await archived.more() } }
          }
      }

      if !items.isEmpty, !archived.ended || archived.problem != nil {
        ArchivedMoreRow(
          fetching: archived.fetching, problem: archived.problem, ended: archived.ended,
          more: { Task { await archived.more() } }
        )
        .selectionDisabled()
        .listRowSeparator(.hidden)
        .listRowBackground(Color.clear)
      }
    }
    .ringRefreshable { await archived.reload() }
    .pageTitle(
      "Archived", subtitle: archived.total.map { $0 == 1 ? "1 conversation" : "\($0) conversations" }
    )
    .overlay {
      if !trimmed.isEmpty, !archived.loading, items.isEmpty {
        ContentUnavailableView.search(text: trimmed)
      } else {
        ResourceStatus(resource: archived, failure: "Couldn't load", ghosted: true)
      }
    }
    .task(id: trimmed) {
      if !trimmed.isEmpty { try? await Task.sleep(for: .milliseconds(150)) }

      guard !Task.isCancelled else { return }

      await archived.watch()
    }
    .pageTools {
      PageTool { DeskSearchField(prompt: "Search archived", text: $query) }
    }
  }
}

struct ArchivedGhost: View {
  var body: some View { ConversationListGhost { ArchivedRowsGhost() } }
}

private struct ArchivedRowsGhost: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    let items = GhostSamples.tickets.prefix(app.dashboard?.archivedCount ?? GhostSamples.tickets.count)

    ForEach(Array(items.enumerated()), id: \.offset) { index, item in
      ArchivedItemLabel(item: item)
        .ghostRow(index, label: "Loading archived conversations")
        .frame(minHeight: ConversationRowLabel.height)
        .selectionDisabled()
        .cardRow(first: index == 0, last: index == items.count - 1)
    }
  }
}

private struct ArchivedMoreRow: View {
  let fetching: Bool
  let problem: String?
  let ended: Bool
  let more: () -> Void

  var body: some View {
    HStack {
      Spacer()

      if fetching {
        LoadingRing(size: .small)
      } else if let problem {
        VStack(spacing: Space.xs) {
          Text(problem).font(.system(size: 12.5)).foregroundStyle(Palette.muted)
          Button("Try again", action: more).buttonStyle(BoardButtonStyle())
        }
      } else if !ended {
        Button("Show more", action: more)
          .buttonStyle(BoardButtonStyle())
          .onAppear(perform: more)
      }

      Spacer()
    }
    .padding(.vertical, Space.sm)
  }
}

private struct ArchivedItemLabel: View {
  @Environment(AppModel.self) private var app
  let item: Ticket
  @State private var hovering = false

  var body: some View {
    HStack(spacing: Space.md) {
      ConversationRowLabel(item: item)

      ZStack(alignment: .trailing) {
        Text(ConversationRow.when(archived)).font(.system(size: 12.5)).foregroundStyle(Palette.dim).monospacedDigit()
          .opacity(hovering ? 0 : 1)

        Button("Unarchive") { app.perform(.archive(item.key, false)) }
          .buttonStyle(BoardButtonStyle())
          .fixedSize()
          .opacity(hovering ? 1 : 0)
          .accessibilityHidden(!hovering)
      }
    }
    .onHover { hovering = $0 }
  }

  private var archived: Date { item.archivedAt.flatMap(ISO8601.date) ?? item.updated }
}
