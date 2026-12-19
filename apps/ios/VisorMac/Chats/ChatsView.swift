import SwiftUI
import VisorKit

struct ChatsView: View {
  @Environment(AppModel.self) private var app
  @State private var query = ""
  @State private var chosen: Set<String> = []
  @State private var showAll = false
  @State private var moves = RowMoves()
  @State private var picked: Set<String> = []
  private var folds = Folds()

  var body: some View {
    let listed = app.dashboard.map {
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
            row($0, places: places)
          }
        }

        if !sections.chats.isEmpty {
          FoldingSection(
            title: "Chats", symbol: Place.chats.symbol, key: ChatListing.chatsKey, items: sections.chats,
            newChat: ("New chat", { app.compose = NewChatRequest() }), places: places, folds: folds
          ) {
            row($0, places: places)
          }
        }
      } else {
        Text("Chats").font(.system(size: 15, weight: .semibold)).ghost(0)
          .frame(maxWidth: .infinity, alignment: .leading)
          .cardHeader(open: true)

        ForEach(Array(GhostSamples.tickets.enumerated()), id: \.offset) { index, item in
          ConversationRowLabel(item: item)
            .ghostRow(index, label: "Loading chats")
            .frame(minHeight: ConversationRowLabel.height)
            .selectionDisabled()
            .cardRow(last: index == GhostSamples.tickets.count - 1)
        }
      }
    } aside: {
      if let dashboard = app.dashboard, let sections {
        let archived = dashboard.archivedCount
        let snoozedOpen = !sections.snoozed.isEmpty && !folds.contains(Folds.snoozed)

        ForEach(linkedShown) { now in
          OtherVisorSection(now: now, items: linked(now), folds: folds)
        }

        if !sections.snoozed.isEmpty {
          FoldingSection(
            title: "Snoozed", symbol: "alarm", key: Folds.snoozed, items: sections.snoozed, continues: archived > 0,
            folds: folds
          ) {
            row($0, status: $0.snoozed.map(ConversationRowLabel.snoozed), icon: "alarm")
          }
        }

        if archived > 0 {
          ArchivedRow(count: archived)
            .tag(Self.archivedTag)
            .cardRow(first: !snoozedOpen, last: true, chosen: picked.contains(Self.archivedTag))
        }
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
    .onChange(of: app.dashboard.map(RowMoves.Ordering.init)) { moves.settle($1) }
    #if DEBUG
      // oxlint-disable-next-line visor/comments -- -VisorShow is passed by the screenshot capture scripts
      // For screenshots: `-VisorShow archived` opens the archive once the dashboard has loaded.
      .onChange(of: app.dashboard == nil, initial: true) { _, loading in
        if DemoMode.panel == "archived", !loading, app.path.isEmpty { showArchived() }
      }
    #endif
    .toolbar {
      // oxlint-disable-next-line visor/comments -- AppKit popovers anchored at the toolbar's trailing edge open past the window
      // The filter before the search field, so its popover opens inside the window rather than past its edge.
      if (listed?.menu ?? []).showsMenu(chosen: chosen) {
        ToolbarItem(placement: .primaryAction) {
          ConversationFilterMenu(label: "Filter chats", headings: listed?.menu ?? [], chosen: $chosen)
            .buttonStyle(ToolbarButtonStyle(iconOnly: true))
        }
        .sharedBackgroundVisibility(.hidden)
      }

      ToolbarItem(placement: .primaryAction) { DeskSearchField(prompt: "Search chats", text: $query) }
        .sharedBackgroundVisibility(.hidden)

      ToolbarItem(placement: .primaryAction) {
        Button("New chat", systemImage: "square.and.pencil") { app.compose = NewChatRequest() }
          .buttonStyle(ToolbarButtonStyle(iconOnly: true))
          .help("New chat")
      }
      .sharedBackgroundVisibility(.hidden)
    }
  }

  private static func subtitle(_ sections: ChatListing.Sections) -> String {
    let open = sections.items.count - sections.snoozed.count

    return open == 1 ? "1 open" : "\(open) open"
  }

  private static let archivedTag = "archived"

  private func showArchived() { app.path.append(.archived) }

  private var opens: [String: () -> Void] {
    var opens: [String: () -> Void] = [Self.archivedTag: showArchived]

    for now in linkedShown {
      for item in linked(now) {
        opens[OtherVisorSection.tag(item, on: now)] = { app.openLinked(item, on: now.instance) }
      }
    }

    return opens
  }

  private var open: [Ticket] { (app.dashboard?.conversations ?? []).filter { !$0.isArchived } }

  private var linkedShown: [LinkedNow] {
    app.group.now.filter { chosen.isEmpty && (!linked($0).isEmpty || ($0.error != nil && !app.group.quiet($0))) }
  }

  private var chatsInWork: Int {
    let inProjects = Set((app.dashboard?.projectSections ?? []).flatMap(\.keys))

    return open.filter { $0.isChat && inProjects.contains($0.key) }.count
  }

  private func linked(_ now: LinkedNow) -> [LinkedItem] {
    now.items.filter { query.isEmpty || $0.summary.localizedStandardContains(query) }
  }

  private func row(_ item: Ticket, places: RowPlaces? = nil, status: String? = nil, icon: String? = nil) -> some View {
    ConversationCardRow(item: item, places: places) {
      ConversationRowLabel(item: item, status: status, icon: icon)
    }
  }
}

private struct ArchivedRow: View {
  let count: Int

  var body: some View {
    HStack(spacing: 14) {
      Image(systemName: "archivebox").font(.system(size: 16)).foregroundStyle(Palette.dim)
        .frame(width: ConversationRowLabel.iconWidth)
      RowTitle(title: "Archived", detail: count == 1 ? "1 conversation" : "\(count) conversations")
      Spacer(minLength: Space.md)
      Image(systemName: "chevron.right").font(.system(size: 11, weight: .semibold)).foregroundStyle(Palette.dim)
    }
    .frame(maxWidth: .infinity, minHeight: ConversationRowLabel.height, alignment: .leading)
    .contentShape(.rect)
    .accessibilityElement(children: .combine)
    .accessibilityHint("Opens the archive")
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
      }
    }
  }
}

struct ArchivedView: View {
  @Environment(AppModel.self) private var app
  @State private var archived = Resource<[Ticket]>()
  @State private var picked: Set<String> = []
  @State private var query = ""

  var body: some View {
    let all = archived.value ?? []
    let items = query.isEmpty ? all : all.filter { Self.matches($0, query) }

    ConversationListPage(list: .archived, shown: items, picked: $picked) {
      CardRows(items: items, headed: false) { item in
        ConversationCardRow(item: item) { ArchivedItemLabel(item: item) }
      }
    }
    .pageTitle(
      "Archived", subtitle: archived.value.map { $0.count == 1 ? "1 conversation" : "\($0.count) conversations" }
    )
    .overlay {
      if !all.isEmpty, items.isEmpty {
        ContentUnavailableView.search(text: query)
      } else {
        ResourceStatus(resource: archived, failure: "Couldn't load", ghosted: true)
      }
    }
    .task(id: app.dashboard?.archivedCount) { await archived.load(app.client) { try await $0.archived() } }
    .toolbar {
      ToolbarItem(placement: .primaryAction) { DeskSearchField(prompt: "Search archived", text: $query) }
        .sharedBackgroundVisibility(.hidden)
    }
  }

  private static func matches(_ item: Ticket, _ query: String) -> Bool {
    item.summary.localizedStandardContains(query) || item.shownKey?.localizedStandardContains(query) == true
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
