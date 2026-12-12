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
    let listed = app.dashboard.map { filtered(moves.shown($0)) }
    let sections = listed?.sections
    let empty = sections?.items.isEmpty == true && linkedShown.isEmpty

    CardList {
      if !chosen.isEmpty {
        ConversationFilterChips(headings: listed?.menu ?? [], chosen: $chosen).padding(.vertical, 8)
      }

      if let dashboard = app.dashboard, let sections {
        let needs = sections.needs
        let places = RowPlaces(
          pinned: sections.pinned.map(\.key), sections: [sections.chats.map(\.key)], moves: moves, app: app)

        if !needs.isEmpty {
          GroupHeader(
            title: "Needs you", count: needs.count, closed: folds.contains(Self.needsKey),
            fold: { folds.toggle(Self.needsKey) }
          ) {
            Image(systemName: Place.needs.symbol).font(.subheadline).frame(width: 20)
          }
          .cardHeader()

          if !folds.contains(Self.needsKey) {
            SwipeCard(inset: ConversationRow.inset) { ForEach(showAll ? needs : Array(needs.prefix(6))) { row($0) } }

            if needs.count > 6 && !showAll {
              Button("Show \(needs.count - 6) more") { withAnimation { showAll = true } }
                .foregroundStyle(Palette.accent)
                .padding(.horizontal, 16)
                .padding(.top, 12)
            }
          }
        }

        if !sections.pinned.isEmpty || places.pinning {
          FoldingSection(
            title: "Pinned", symbol: "pin", key: Folds.pinned, items: sections.pinned, pinning: places, folds: folds
          ) {
            row($0, places: places)
          }
        }

        if !sections.chats.isEmpty {
          FoldingSection(
            title: "Chats", symbol: Place.chats.symbol, key: Self.chatsKey, items: sections.chats,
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
          .cardHeader()

          if !folds.contains(now.instance.url) {
            SwipeCard(inset: ConversationRow.inset) {
              if let error = now.error {
                Label(error, systemImage: "exclamationmark.triangle")
                  .font(.subheadline)
                  .foregroundStyle(Palette.muted)
                  .frame(maxWidth: .infinity, alignment: .leading)
                  .cardRowSurface()
              }

              ForEach(linked(now)) { item in
                Button {
                  app.openLinked(item, on: now.instance)
                } label: {
                  LinkedItemRow(item: item)
                }
                .buttonStyle(CardRowStyle())
              }
            }
          }
        }

        if dashboard.archivedCount > 0 {
          SwipeCard {
            NavigationLink(value: Route.archived) {
              HStack {
                Text("Archived").foregroundStyle(Palette.muted)
                Spacer()
                Text("\(dashboard.archivedCount)").foregroundStyle(Palette.dim)
              }
            }
            .buttonStyle(CardRowStyle())
          }
          .padding(.top, 8)
        }
      } else {
        Text("Chats").cardTitle()

        SwipeCard(inset: ConversationRow.inset) {
          ForEach(Array(GhostSamples.tickets.enumerated()), id: \.offset) { index, item in
            ConversationRow(item: item)
              .ghostRow(index, label: "Loading chats")
              .cardRowSurface()
          }
        }
      }
    }
    .refreshable { await app.refresh() }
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
    .pinnedBar(.bottom, inset: false) {
      if empty, query.isEmpty, chosen.isEmpty, app.compose == nil { NewChatBar() }
    }
    .onChange(of: app.dashboard.map(RowMoves.Ordering.init)) { moves.settle($1) }
    .searchInBar("Search chats", text: $query, enabled: app.selecting != .chats)
    .conversationSelection(.chats, shown: sections.map(shown) ?? [], picked: $picked)
    .toolbar {
      if app.selecting != .chats {
        if (listed?.menu ?? []).showsMenu(chosen: chosen) {
          ToolbarItem(placement: .topBarTrailing) {
            ConversationFilterMenu(label: "Filter chats", headings: listed?.menu ?? [], chosen: $chosen)
          }
        }
        ToolbarItem(placement: .topBarTrailing) {
          Button("New chat", systemImage: "square.and.pencil") {
            app.compose = NewChatRequest()
          }
          .tint(Palette.text)
        }
      }
    }
  }

  private static let needsKey = "needs"
  private static let chatsKey = "chats"

  private struct Sections {
    let needs: [Ticket]
    let pinned: [Ticket]
    let chats: [Ticket]
    let snoozed: [Ticket]

    var items: [Ticket] { needs + pinned + chats + snoozed }
  }

  private func filtered(_ dashboard: Dashboard) -> (sections: Sections, menu: [ConversationFilters.Heading]) {
    let waiting = self.waiting
    let options = ConversationFilters.chats.options(
      sections(dashboard) { _ in true }.items, chosen: chosen, projects: [])
    let shown = sections(dashboard) { matches($0) && options.keeps($0, chosen: chosen, waiting: waiting) }

    return (shown, options.menu(sections(dashboard, keeping: matches).items, chosen: chosen, waiting: waiting))
  }

  private func sections(_ dashboard: Dashboard, keeping keep: (Ticket) -> Bool) -> Sections {
    let waiting = app.live.needs.rows.compactMap(\.conversation)
    let open = self.open.filter(keep)
    let free = { (item: Ticket) in !waiting.contains(item.key) && item.snoozed == nil }
    let byKey = Dictionary(open.map { ($0.key, $0) }) { first, _ in first }
    let chats = dashboard.section(Dashboard.Section.chats).compactMap { byKey[$0] }

    return Sections(
      needs: waiting.compactMap { key in open.first { $0.key == key } },
      pinned: dashboard.pinned(among: open.filter(free)),
      chats: chats.filter { free($0) && !dashboard.pinned($0.key) },
      snoozed: chats.filter { $0.snoozed != nil })
  }

  private func shown(_ sections: Sections) -> [Ticket] {
    let needs = folds.contains(Self.needsKey) ? [] : showAll ? sections.needs : Array(sections.needs.prefix(6))
    let pinned = folds.contains(Folds.pinned) ? [] : sections.pinned
    let chats = folds.contains(Self.chatsKey) ? [] : sections.chats
    let snoozed = folds.contains(Folds.snoozed) ? [] : sections.snoozed

    return needs + pinned + chats + snoozed
  }

  private var waiting: Set<String> { Set(app.live.needs.rows.compactMap(\.conversation)) }

  private var open: [Ticket] { (app.dashboard?.conversations ?? []).filter { !$0.isArchived } }

  // oxlint-disable-next-line visor/comments
  // Linked items don't say what started them, so filters leave other Visors out.
  private var linkedShown: [LinkedNow] {
    app.group.now.filter { chosen.isEmpty && ($0.error != nil || !linked($0).isEmpty) }
  }

  private var chatsInWork: Int {
    let inProjects = Set((app.dashboard?.projectSections ?? []).flatMap(\.keys))

    return open.filter { $0.isChat && inProjects.contains($0.key) }.count
  }

  private func linked(_ now: LinkedNow) -> [LinkedItem] {
    now.items.filter { query.isEmpty || $0.summary.localizedStandardContains(query) }
  }

  private func matches(_ item: Ticket) -> Bool {
    query.isEmpty || item.summary.localizedStandardContains(query) || item.key.localizedStandardContains(query)
  }

  private func row(
    _ item: Ticket, places: RowPlaces? = nil, trailing: String? = nil, icon: String? = nil
  )
    -> some View
  {
    ConversationCardRow(item: item, list: .chats, picked: $picked, places: places) {
      ConversationRow(item: item, trailing: trailing, icon: icon)
    }
  }
}

private struct NoChats: View {
  @Environment(AppModel.self) private var app
  let inWork: Int

  var body: some View {
    VStack(spacing: 12) {
      MascotMark().frame(width: 96, height: 96).accessibilityHidden(true)

      VStack(spacing: 6) {
        Text("No chats yet").font(.title3.weight(.semibold)).foregroundStyle(Palette.text)

        Text("Ask anything. Pick a project to keep it in Work.")
          .font(.subheadline)
          .foregroundStyle(Palette.muted)
          .multilineTextAlignment(.center)
      }

      if inWork > 0 {
        Button {
          app.show(Place.work.path)
        } label: {
          HStack(spacing: 4) {
            Text(inWork == 1 ? "1 chat in Work" : "\(inWork) chats in Work")
            Image(systemName: "chevron.right").font(.footnote.weight(.semibold))
          }
          .font(.subheadline.weight(.medium))
        }
        .foregroundStyle(Palette.accent)
        .padding(.top, 4)
      }
    }
    .padding(.horizontal, 32)
  }
}

private struct NewChatBar: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    Button {
      app.compose = NewChatRequest()
    } label: {
      Text("Ask Visor anything")
        .foregroundStyle(Palette.dim)
        .lineLimit(1)
        .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
        .padding(.leading, 18)
        .contentShape(.capsule)
    }
    .buttonStyle(.plain)
    .glassEffect(Palette.glass.interactive(), in: .capsule)
    .accessibilityLabel("New chat")
    .padding(.horizontal, MascotButton.inset)
    .padding(.bottom, 8)
  }
}

struct ArchivedView: View {
  @Environment(AppModel.self) private var app
  @State private var archived = Resource<[Ticket]>()
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var picked: Set<String> = []

  var body: some View {
    let items = archived.value ?? []

    CardList {
      if !items.isEmpty {
        SwipeCard(inset: ConversationRow.inset) {
          ForEach(items) { item in
            ConversationCardRow(item: item, list: .archived, picked: $picked) { ConversationRow(item: item) }
          }
        }
      }
    }
    .pageTitle("Archived")
    .overlay { ResourceStatus(resource: archived, failure: "Couldn't load", ghosted: true) }
    .conversationSelection(.archived, shown: archived.value ?? [], picked: $picked)
    .task(id: app.dashboard?.archivedCount) { await archived.load(app.client) { try await $0.archived() } }
  }
}
