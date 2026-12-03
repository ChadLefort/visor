import SwiftUI
import VisorKit

struct ChatsView: View {
  @Environment(AppModel.self) private var app
  @State private var query = ""
  @State private var filters: Set<ChatFilter> = []
  @State private var showAll = false
  @AppStorage("foldedSections") private var foldedKeys = ""
  @State private var editing: Project?
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var picked: Set<String> = []

  var body: some View {
    let sections = app.dashboard.map(self.sections)

    List(selection: $picked) {
      if let dashboard = app.dashboard, let sections {
        let needs = sections.needs

        if !needs.isEmpty {
          Section {
            if !folded.contains(Self.needsKey) {
              ForEach(showAll ? needs : Array(needs.prefix(6))) { row($0) }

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

        if !sections.general.isEmpty {
          Section {
            if !folded.contains(Self.chatsKey) { ForEach(sections.general) { row($0) } }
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
              ForEach(group.chats) { row($0, background: group.project.rowBackground) }
            }
          } header: {
            GroupHeader(
              title: group.project.name, count: group.chats.count, tint: group.project.tint,
              closed: folded.contains(group.project.path), fold: { fold(group.project.path) },
              newChat: (
                "New chat in \(group.project.name)", { app.compose = NewChatRequest(directory: group.project) }
              ),
              edit: group.known ? { editing = group.project } : nil
            ) {
              ProjectIcon(project: group.project)
            }
          }
        }

        if !sections.snoozed.isEmpty {
          Section {
            if !folded.contains(Self.snoozedKey) {
              ForEach(sections.snoozed) { item in
                row(item, trailing: item.snoozed.map(Self.when), icon: "alarm")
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
            NavigationLink(value: Route.archived) {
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
    .sheet(item: $editing) { ProjectSheet(project: $0) }
    .sensoryFeedback(.impact, trigger: editing) { $1 != nil }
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
  private static let chatsKey = "chats"
  private static let snoozedKey = "snoozed"

  private struct Sections {
    let needs: [Ticket]
    let general: [Ticket]
    let groups: [ProjectGroups.Group<Ticket>]
    let snoozed: [Ticket]
  }

  private func sections(_ dashboard: Dashboard) -> Sections {
    let open = ChatFilter.apply(filters, to: listed.filter(matches))
    let waiting = app.live.needs.rows.compactMap(\.conversation)
    let sorted = ProjectGroups.make(
      projects: dashboard.projects ?? [],
      chats: open.filter { !waiting.contains($0.key) && $0.snoozed == nil }.newestFirst,
      repository: \.repository,
      pinned: dashboard.pins?.compactMap { $0.kind == "project" ? $0.path : nil } ?? [], elsewhere: [])

    return Sections(
      needs: waiting.compactMap { key in open.first { $0.key == key } }, general: sorted.general,
      groups: sorted.groups.filter { !narrowed || !$0.chats.isEmpty }, snoozed: open.filter { $0.snoozed != nil })
  }

  private func shown(_ sections: Sections) -> [Ticket] {
    let needs = folded.contains(Self.needsKey) ? [] : showAll ? sections.needs : Array(sections.needs.prefix(6))
    let general = folded.contains(Self.chatsKey) ? [] : sections.general
    let groups = sections.groups.filter { !folded.contains($0.project.path) }.flatMap(\.chats)
    let snoozed = folded.contains(Self.snoozedKey) ? [] : sections.snoozed

    return needs + general + groups + snoozed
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
    _ item: Ticket, trailing: String? = nil, icon: String? = nil, background: Color = Palette.panel
  ) -> some View {
    NavigationLink(value: Route.conversation(item.key)) {
      ConversationRow(item: item, trailing: trailing, icon: icon)
    }
    .listRowBackground(background)
    .conversationMenu(item, swipes: .chats)
  }
}

private struct GroupHeader<Icon: View>: View {
  let title: String
  let count: Int
  var tint: Color?
  let closed: Bool
  let fold: () -> Void
  var newChat: (label: String, start: () -> Void)?
  var edit: (() -> Void)?
  @ViewBuilder let icon: () -> Icon

  var body: some View {
    HStack(spacing: 8) {
      HStack(spacing: 8) {
        Image(systemName: "chevron.down")
          .font(.caption.weight(.bold))
          .rotationEffect(.degrees(closed ? -90 : 0))
        icon()
        Text(title).lineLimit(1)
        Text("\(count)").font(.caption.weight(.semibold)).padding(.horizontal, 7).padding(.vertical, 2)
          .background(tint?.opacity(0.18) ?? Palette.panelLight, in: .capsule)
        Spacer(minLength: 0)
      }
      .contentShape(.rect)
      .onTapGesture(perform: fold)
      .onLongPressGesture { edit?() }
      .accessibilityElement(children: .ignore)
      .accessibilityLabel("\(title), \(count) chats")
      .accessibilityValue(closed ? "Folded" : "Open")
      .accessibilityAddTraits(.isButton)
      .accessibilityAction(.default, fold)
      .accessibilityActions {
        if let edit { Button("Edit project", action: edit) }
      }

      if let newChat {
        Button(newChat.label, systemImage: "plus", action: newChat.start)
          .labelStyle(.iconOnly)
          .font(.body.weight(.semibold))
          .foregroundStyle(Palette.accent)
          .frame(width: 32, height: 32)
          .background(Palette.panel, in: .circle)
          .buttonStyle(.plain)
      }
    }
    .font(.subheadline.weight(.semibold))
    .foregroundStyle(Palette.muted)
    .textCase(nil)
  }
}

struct ArchivedView: View {
  @Environment(AppModel.self) private var app
  @State private var archived = Resource<[Ticket]>()
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var picked: Set<String> = []

  var body: some View {
    List(archived.value ?? [], selection: $picked) { item in
      NavigationLink(value: Route.conversation(item.key)) { ConversationRow(item: item) }
        .listRowBackground(Palette.panel)
        .conversationMenu(item, swipes: .archived)
    }
    .listScreen()
    .pageTitle("Archived")
    .overlay { ResourceStatus(resource: archived, failure: "Couldn't load", ghosted: true) }
    .conversationSelection(.archived, shown: archived.value ?? [], picked: $picked)
    .task(id: app.dashboard?.archivedCount) { await archived.load(app.client) { try await $0.archived() } }
  }
}
