import SwiftUI
import VisorKit

struct ChatsView: View {
  @Environment(AppModel.self) private var app
  @State private var query = ""
  @State private var filters: Set<ChatFilter> = []
  @State private var showAll = false
  @AppStorage("foldedSections") private var foldedKeys = ""
  @State private var editing: Project?
  @State private var moved: [String]?
  @State private var sending: Task<Void, Never>?
  @State private var held: HeldHeader?
  @State private var frames = HeaderFrames()
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var picked: Set<String> = []
  @State private var swiped: String?

  var body: some View {
    let sections = app.dashboard.map(self.sections)

    List(selection: $picked) {
      if let dashboard = app.dashboard, let sections {
        let needs = sections.needs

        if !needs.isEmpty {
          Section {
            if !folded.contains(Self.needsKey) {
              let shown = showAll ? needs : Array(needs.prefix(6))

              ForEach(shown) { row($0, in: shown) }

              if needs.count > 6 && !showAll {
                Button("Show \(needs.count - 6) more") { withAnimation { showAll = true } }
                  .foregroundStyle(Palette.accent)
                  .listRowBackground(Color.clear)
              }
            }
          } header: {
            GroupHeader(
              title: "Needs you", count: needs.count, closed: folded.contains(Self.needsKey),
              fold: { fold(Self.needsKey) }
            ) {
              sectionIcon(Place.needs.symbol)
            }
          }
        }

        if !sections.pinned.isEmpty {
          Section {
            if !folded.contains(Self.pinnedKey) { ForEach(sections.pinned) { row($0, in: sections.pinned) } }
          } header: {
            GroupHeader(
              title: "Pinned", count: sections.pinned.count, closed: folded.contains(Self.pinnedKey),
              fold: { fold(Self.pinnedKey) }
            ) {
              sectionIcon("pin")
            }
          }
        }

        if !sections.general.isEmpty {
          Section {
            if !folded.contains(Self.chatsKey) { ForEach(sections.general) { row($0, in: sections.general) } }
          } header: {
            GroupHeader(
              title: "Chats", count: sections.general.count, closed: folded.contains(Self.chatsKey),
              fold: { fold(Self.chatsKey) }, newChat: ("New chat", { app.compose = NewChatRequest() })
            ) {
              sectionIcon(Place.chats.symbol)
            }
          }
        }

        ForEach(sections.groups) { group in
          Section {
            if !folded.contains(group.project.path) {
              ForEach(group.chats) { row($0, in: group.chats, background: group.project.rowBackground) }
            }
          } header: {
            projectHeader(group, order: sections.order)
          }
        }

        if !sections.snoozed.isEmpty {
          Section {
            if !folded.contains(Self.snoozedKey) {
              ForEach(sections.snoozed) { item in
                row(item, in: sections.snoozed, trailing: item.snoozed.map(Self.when), icon: "alarm")
              }
            }
          } header: {
            GroupHeader(
              title: "Snoozed", count: sections.snoozed.count, closed: folded.contains(Self.snoozedKey),
              fold: { fold(Self.snoozedKey) }
            ) {
              sectionIcon("alarm")
            }
          }
        }

        // oxlint-disable-next-line visor/comments
        // Linked items don't say what started them, so filters leave other Visors out.
        ForEach(app.group.now.filter { filters.isEmpty && ($0.error != nil || !linked($0).isEmpty) }) { now in
          Section {
            if !folded.contains(now.instance.url) {
              if let error = now.error {
                Label(error, systemImage: "exclamationmark.triangle")
                  .font(.subheadline)
                  .foregroundStyle(Palette.muted)
                  .listRowBackground(Palette.panel)
              }

              ForEach(linked(now)) { item in
                Button {
                  app.openLinked(item, on: now.instance)
                } label: {
                  LinkedItemRow(item: item)
                }
                .listRowBackground(Palette.panel)
                .selectionDisabled()
              }
            }
          } header: {
            GroupHeader(
              title: "On \(now.instance.name)", count: linked(now).count, closed: folded.contains(now.instance.url),
              fold: { fold(now.instance.url) },
              newChat: ("New chat on \(now.instance.name)", { app.compose = NewChatRequest(instance: now.instance) })
            ) {
              InstanceBadge(instance: now.instance, size: 20)
            }
          }
        }

        if dashboard.archivedCount > 0 {
          Section {
            // oxlint-disable-next-line visor/comments
            // A NavigationLink in this selectable List pushes Archived twice.
            Button {
              app.path.append(.archived)
            } label: {
              HStack {
                Text("Archived").foregroundStyle(Palette.muted)
                Spacer()
                Text("\(dashboard.archivedCount)").foregroundStyle(Palette.dim)
              }
            }
            .listRowBackground(Palette.panel)
          }
        }
      } else {
        Section {
          ForEach(Array(GhostSamples.tickets.enumerated()), id: \.offset) { index, item in
            ConversationRow(item: item)
              .ghostRow(index, label: "Loading chats")
              .listRowBackground(Palette.panel)
          }
        } header: {
          Text("Chats").font(.subheadline.weight(.semibold)).foregroundStyle(Palette.muted).textCase(nil)
        }
      }
    }
    .navigationLinkIndicatorVisibility(.hidden)
    .listScreen()
    .refreshable { await app.refresh() }
    .pageTitle("Chats")
    .searchInBar("Search chats", text: $query, enabled: app.selecting != .chats)
    .conversationSelection(.chats, shown: sections.map(shown) ?? [], picked: $picked)
    .overlay {
      if let held, let project = app.dashboard?.projects?.first(where: { $0.path == held.id }) {
        HeldHeaderPreview(held: held) {
          HStack(spacing: 8) {
            ProjectIcon(project: project)
            Text(project.name).font(.body.weight(.medium)).foregroundStyle(Palette.text)
          }
        }
      }
    }
    .sheet(item: $editing) { ProjectSheet(project: $0) }
    .onChange(of: app.dashboard?.projects) { moved = nil }
    .toolbar {
      if app.selecting != .chats {
        ToolbarItem(placement: .topBarTrailing) {
          ChatFilterMenu(chosen: $filters, items: listed)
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
  private static let pinnedKey = "pinned"
  private static let chatsKey = "chats"
  private static let snoozedKey = "snoozed"

  private struct Sections {
    let needs: [Ticket]
    let pinned: [Ticket]
    let general: [Ticket]
    let groups: [ProjectGroups.Group<Ticket>]
    let snoozed: [Ticket]
    let order: Order
  }

  private struct Order {
    let paths: [String]
    let pinned: [String]
  }

  private func sections(_ dashboard: Dashboard) -> Sections {
    let open = ChatFilter.apply(filters, to: listed.filter(matches))
    let waiting = app.live.needs.rows.compactMap(\.conversation)
    let projects = ordered(dashboard.projects ?? [])
    let unclaimed = open.filter { !waiting.contains($0.key) && $0.snoozed == nil }
    let sorted = ProjectGroups.make(
      projects: projects, chats: unclaimed.filter { !dashboard.pinned($0.key) }.newestFirst, repository: \.repository,
      elsewhere: [])

    return Sections(
      needs: waiting.compactMap { key in open.first { $0.key == key } },
      pinned: dashboard.pinned(among: unclaimed), general: sorted.general,
      groups: sorted.groups.filter { !narrowed || !$0.chats.isEmpty }, snoozed: open.filter { $0.snoozed != nil },
      order: Order(
        paths: projects.map(\.path),
        pinned: dashboard.pins?.compactMap { $0.kind == "project" ? $0.path : nil } ?? []))
  }

  private func ordered(_ projects: [Project]) -> [Project] {
    guard let moved else { return projects }

    let place = { (project: Project) in moved.firstIndex(of: project.path) ?? moved.count }

    return projects.enumerated().sorted { (place($0.element), $0.offset) < (place($1.element), $1.offset) }.map(
      \.element)
  }

  private func projectHeader(_ group: ProjectGroups.Group<Ticket>, order: Order) -> some View {
    let project = group.project
    let step = { (by: Int) in ProjectOrder.step(order.paths, pinned: order.pinned, path: project.path, by: by) }
    let moves = [("Move up", step(-1)), ("Move down", step(1))]

    let landing = { (target: String) in
      let move = ProjectOrder.drop(order.paths, path: project.path, onto: target)

      return ProjectOrder.move(order.paths, pinned: order.pinned, move) == nil ? nil : move
    }

    return GroupHeader(
      title: project.name, count: group.chats.count, tint: project.tint, closed: folded.contains(project.path),
      fold: { fold(project.path) },
      newChat: ("New chat in \(project.name)", { app.compose = NewChatRequest(directory: project) }),
      edit: group.known ? { editing = project } : nil,
      moves: moves.compactMap { label, move in
        move.map { move in HeaderAction(label: label) { self.move(move, in: order) } }
      },
      lift: group.known
        ? HeaderLift(
          project.path, frames: frames, held: $held, accepts: { landing($0) != nil },
          drop: { target in if let move = landing(target) { self.move(move, in: order) } }) : nil,
      landing: HeaderLanding(id: project.path, frames: frames, held: held),
      icon: { ProjectIcon(project: project) })
  }

  private func move(_ move: ProjectOrder.Move, in order: Order) {
    guard let next = ProjectOrder.move(order.paths, pinned: order.pinned, move) else { return }

    let name = app.dashboard?.projects?.first { $0.path == move.path }?.name ?? ProjectGroups.repositoryName(move.path)

    withAnimation(.snappy) { moved = next }

    let previous = sending

    sending = Task {
      await previous?.value

      let saved: Void? = await app.attempt("Couldn't move \(name)") { try await $0.moveProject(move) }

      if saved == nil { withAnimation(.snappy) { moved = nil } }
    }
  }

  private func shown(_ sections: Sections) -> [Ticket] {
    let needs = folded.contains(Self.needsKey) ? [] : showAll ? sections.needs : Array(sections.needs.prefix(6))
    let pinned = folded.contains(Self.pinnedKey) ? [] : sections.pinned
    let general = folded.contains(Self.chatsKey) ? [] : sections.general
    let groups = sections.groups.filter { !folded.contains($0.project.path) }.flatMap(\.chats)
    let snoozed = folded.contains(Self.snoozedKey) ? [] : sections.snoozed

    return needs + pinned + general + groups + snoozed
  }

  private var listed: [Ticket] { (app.dashboard?.conversations ?? []).filter { !$0.isArchived } }

  private var narrowed: Bool { !query.isEmpty || !filters.isEmpty }

  private var folded: Set<String> { Set(foldedKeys.split(separator: "\n").map(String.init)) }

  private func linked(_ now: LinkedNow) -> [LinkedItem] {
    now.items.filter { query.isEmpty || $0.summary.localizedStandardContains(query) }
  }

  private func sectionIcon(_ symbol: String) -> some View {
    Image(systemName: symbol).font(.subheadline).frame(width: 20)
  }

  private func fold(_ key: String) {
    withAnimation(.snappy) {
      foldedKeys = (folded.contains(key) ? folded.subtracting([key]) : folded.union([key])).sorted()
        .joined(separator: "\n")
    }
  }

  private func matches(_ item: Ticket) -> Bool {
    query.isEmpty || item.summary.localizedStandardContains(query) || item.key.localizedStandardContains(query)
  }

  static func when(_ date: Date) -> String {
    DayTime.text(
      date,
      otherwise: date.timeIntervalSinceNow < 6 * 86_400
        ? .dateTime.weekday(.abbreviated) : .dateTime.month(.abbreviated).day())
  }

  private func row(
    _ item: Ticket, in section: [Ticket], trailing: String? = nil, icon: String? = nil,
    background: Color = Palette.panel
  ) -> some View {
    NavigationLink(value: Route.conversation(item.key)) {
      ConversationRow(item: item, trailing: trailing, icon: icon)
    }
    .conversationMenu(item, swipes: .chats)
    .swipeRowBackground(background, row: item.id, of: section.map(\.id), swiped: $swiped)
  }
}

struct ArchivedView: View {
  @Environment(AppModel.self) private var app
  @State private var archived = Resource<[Ticket]>()
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var picked: Set<String> = []
  @State private var swiped: String?

  var body: some View {
    let items = archived.value ?? []

    List(items, selection: $picked) { item in
      NavigationLink(value: Route.conversation(item.key)) { ConversationRow(item: item) }
        .conversationMenu(item, swipes: .archived)
        .swipeRowBackground(row: item.id, of: items.map(\.id), swiped: $swiped)
    }
    .listScreen()
    .pageTitle("Archived")
    .overlay { ResourceStatus(resource: archived, failure: "Couldn't load", ghosted: true) }
    .conversationSelection(.archived, shown: archived.value ?? [], picked: $picked)
    .task(id: app.dashboard?.archivedCount) { await archived.load(app.client) { try await $0.archived() } }
  }
}
