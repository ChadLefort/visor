import SwiftUI
import VisorKit

struct ChatsView: View {
  @Environment(AppModel.self) private var app
  @State private var query = ""
  @State private var chosen: Set<String> = []
  @State private var showAll = false
  @State private var moves = RowMoves()
  private var folds = Folds()
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var picked: Set<String> = []

  var body: some View {
    let listed = app.dashboard.map {
      ChatListing(
        moves.shown($0), query: query, chosen: chosen, waiting: app.live.needs.rows.compactMap(\.conversation))
    }
    let sections = listed?.sections
    let empty = sections?.items.isEmpty == true && linkedShown.isEmpty

    ListPage {
      if let dashboard = app.dashboard, let sections {
        let places = RowPlaces(
          pinned: sections.pinned.map(\.key), sections: [sections.chats.map(\.key)], moves: moves, app: app)

        NeedsYouSection(items: sections.needs, showAll: $showAll, folds: folds) { row($0) }

        if !sections.pinned.isEmpty || places.pinning {
          FoldingSection(
            title: "Pinned", symbol: "pin", key: Folds.pinned, items: sections.pinned, pinning: places, folds: folds
          ) {
            row($0, places: places)
          }
        }

        if !sections.chats.isEmpty {
          FoldingSection(
            title: "Chats", symbol: Place.chats.symbol, key: ChatListing.chatsKey, items: sections.chats,
            newChat: ("New chat", { app.compose = NewChatRequest() }), folds: folds
          ) {
            row($0, places: places)
          }
        }

        if !sections.snoozed.isEmpty {
          FoldingSection(title: "Snoozed", symbol: "alarm", key: Folds.snoozed, items: sections.snoozed, folds: folds) {
            row($0, trailing: $0.snoozed.map(ConversationRow.when), icon: "alarm")
          }
        }

        ForEach(linkedShown) { now in
          GroupHeader(
            title: "On \(now.instance.name)", count: linked(now).count, closed: folds.contains(now.instance.url),
            fold: { folds.toggle(now.instance.url) },
            newChat: ("New chat on \(now.instance.name)", { app.compose = NewChatRequest(instance: now.instance) })
          ) {
            InstanceBadge(instance: now.instance, size: 20)
          }
          .listHeader()

          if !folds.contains(now.instance.url) {
            RowGroup(inset: ConversationRow.inset) {
              if let error = now.error {
                Label(error, systemImage: "exclamationmark.triangle")
                  .font(.subheadline)
                  .foregroundStyle(Palette.muted)
                  .frame(maxWidth: .infinity, alignment: .leading)
                  .listRowSurface()
              }

              ForEach(linked(now)) { item in
                Button {
                  app.openLinked(item, on: now.instance)
                } label: {
                  LinkedItemRow(item: item)
                }
                .buttonStyle(ListRowStyle())
              }
            }
          }
        }

        if dashboard.archivedCount > 0 {
          RowGroup(inset: 16) {
            NavigationLink(value: Route.archived) {
              HStack {
                Text("Archived").foregroundStyle(Palette.muted)
                Spacer()
                Text("\(dashboard.archivedCount)").foregroundStyle(Palette.dim)
              }
            }
            .buttonStyle(ListRowStyle())
          }
          .padding(.top, 8)
        }
      } else {
        Text("Chats").listTitle()

        RowGroup(inset: ConversationRow.inset) {
          ForEach(Array(GhostSamples.tickets.enumerated()), id: \.offset) { index, item in
            ConversationRowLabel(item: item)
              .ghostRow(index, label: "Loading chats")
              .listRowSurface()
          }
        }
      }
    }
    .ringRefreshable { await app.refresh() }
    .pageTitle("Chats")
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
    .conversationSearch("Search chats", text: $query, enabled: app.selecting != .chats)
    .conversationSelection(.chats, shown: listed?.shown(folds, showAll: showAll) ?? [], picked: $picked)
    .barItems {
      if app.selecting != .chats {
        if (listed?.menu ?? []).showsMenu(chosen: chosen) {
          ToolbarItem(placement: .barTrailing) {
            ConversationFilterMenu(label: "Filter chats", headings: listed?.menu ?? [], chosen: $chosen)
          }
        }
        ToolbarItem(placement: .barTrailing) {
          Button("New chat", systemImage: "square.and.pencil") {
            app.compose = NewChatRequest()
          }
          .tint(Palette.text)
        }
      }
    }
  }

  private var open: [Ticket] { (app.dashboard?.conversations ?? []).filter { !$0.isArchived } }

  // oxlint-disable-next-line visor/comments -- linked Visors don't say what started an item
  // Linked items don't say what started them, so filters leave other Visors out.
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

  private func row(
    _ item: Ticket, places: RowPlaces? = nil, trailing: String? = nil, icon: String? = nil
  )
    -> some View
  {
    ConversationCardRow(item: item, list: .chats, picked: $picked, places: places) {
      ConversationRowLabel(item: item, trailing: trailing, icon: icon)
    }
  }
}

struct ArchivedView: View {
  @Environment(AppModel.self) private var app
  private var archived: Pages<ArchivedPage> { app.queries[ChatsService.archivedPages()] }
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var picked: Set<String> = []

  var body: some View {
    let items = archived.items

    ListPage {
      if !items.isEmpty {
        RowGroup(inset: ConversationRow.inset) {
          ForEach(items) { item in
            ConversationCardRow(item: item, list: .archived, picked: $picked) { ConversationRowLabel(item: item) }
              .onAppear {
                if archived.shouldLoadMore(at: item, in: items) { Task { await archived.more() } }
              }
          }
        }

        if !archived.ended || archived.problem != nil {
          HStack {
            Spacer()

            if archived.fetching {
              ProgressView()
            } else if let problem = archived.problem {
              VStack(spacing: 8) {
                Text(problem).font(.footnote).foregroundStyle(Palette.muted)
                Button("Try again") { Task { await archived.more() } }
              }
            } else if !archived.ended {
              Button("Show more") { Task { await archived.more() } }
                .onAppear { Task { await archived.more() } }
            }

            Spacer()
          }
          .padding(.vertical, 12)
        }
      }
    }
    .ringRefreshable { await archived.reload() }
    .pageTitle("Archived")
    .overlay { ResourceStatus(resource: archived, failure: "Couldn't load", ghosted: true) }
    .conversationSelection(.archived, shown: items, picked: $picked)
    .task { await archived.watch() }
    .onChange(of: app.dashboard?.archivedCount) { old, new in
      if old != nil, old != new { Task { await archived.reload() } }
    }
  }
}
