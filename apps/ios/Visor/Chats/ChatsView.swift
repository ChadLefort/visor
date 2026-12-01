import SwiftUI
import VisorKit

struct ChatsView: View {
  @Environment(AppModel.self) private var app
  @State private var query = ""
  @State private var showAll = false
  @AppStorage("foldedSections") private var foldedKeys = ""
  @State private var editing: Project?

  var body: some View {
    List {
      if let dashboard = app.dashboard {
        let open = dashboard.conversations.filter { !$0.isArchived && matches($0) }
        let waiting = app.live.needs.rows.compactMap(\.conversation)
        let needs = waiting.compactMap { key in open.first { $0.key == key } }
        let snoozed = open.filter { $0.snoozed != nil }
        let sorted = ProjectGroups.make(
          projects: dashboard.projects ?? [],
          chats: open.filter { !waiting.contains($0.key) && $0.snoozed == nil }.newestFirst,
          repository: \.repository,
          pinned: dashboard.pins?.compactMap { $0.kind == "project" ? $0.path : nil } ?? [], elsewhere: [])

        if !needs.isEmpty {
          Section {
            ForEach(showAll ? needs : Array(needs.prefix(6))) { row($0) }

            if needs.count > 6 && !showAll {
              Button("Show \(needs.count - 6) more") { withAnimation { showAll = true } }
                .foregroundStyle(Palette.accent)
                .listRowBackground(Color.clear)
            }
          } header: {
            header("Needs you", count: needs.count)
          }
        }

        if !sorted.general.isEmpty {
          Section {
            ForEach(sorted.general) { row($0) }
          } header: {
            header("Chats")
          }
        }

        ForEach(sorted.groups.filter { query.isEmpty || !$0.chats.isEmpty }) { group in
          Section {
            if !folded.contains(group.project.path) {
              ForEach(group.chats) { row($0, background: group.project.rowBackground) }
            }
          } header: {
            GroupHeader(
              title: group.project.name, count: group.chats.count, tint: group.project.tint,
              closed: folded.contains(group.project.path), fold: { fold(group.project.path) },
              newChat: ("New chat in \(group.project.name)", { app.compose = NewChatRequest(folder: group.project) }),
              edit: group.known ? { editing = group.project } : nil
            ) {
              ProjectIcon(project: group.project)
            }
          }
        }

        if !snoozed.isEmpty {
          Section {
            ForEach(snoozed) { item in
              row(item, trailing: item.snoozed.map(Self.when), icon: "alarm")
            }
          } header: {
            header("Snoozed", count: snoozed.count)
          }
        }

        ForEach(app.group.now.filter { $0.error != nil || !linked($0).isEmpty }) { now in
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
              }
            }
          } header: {
            GroupHeader(
              title: "On \(now.instance.name)", count: linked(now).count, tint: nil,
              closed: folded.contains(now.instance.url), fold: { fold(now.instance.url) },
              newChat: ("New chat on \(now.instance.name)", { app.compose = NewChatRequest(instance: now.instance) }),
              edit: nil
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
          header("Chats")
        }
      }
    }
    .navigationLinkIndicatorVisibility(.hidden)
    .listScreen()
    .refreshable { await app.refresh() }
    .pageTitle("Chats")
    .searchInBar("Search chats", text: $query)
    .sheet(item: $editing) { ProjectSheet(project: $0) }
    .sensoryFeedback(.impact, trigger: editing) { $1 != nil }
    .toolbar {
      ToolbarItem(placement: .topBarTrailing) {
        Button("New chat", systemImage: "square.and.pencil") {
          app.compose = NewChatRequest()
        }
        .tint(Palette.text)
      }
    }
  }

  private var folded: Set<String> { Set(foldedKeys.split(separator: "\n").map(String.init)) }

  private func linked(_ now: LinkedNow) -> [LinkedItem] {
    now.items.filter { query.isEmpty || $0.summary.localizedStandardContains(query) }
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

  private func header(_ title: String, count: Int? = nil) -> some View {
    HStack(spacing: 8) {
      Text(title)

      if let count {
        Text("\(count)").font(.caption.weight(.semibold)).padding(.horizontal, 7).padding(.vertical, 2)
          .background(Palette.panelLight, in: .capsule)
      }
    }
    .font(.subheadline.weight(.semibold))
    .foregroundStyle(Palette.muted)
    .textCase(nil)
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
    .swipeActions { ConversationSwipes(item: item) }
    .conversationMenu(item)
  }
}

private struct GroupHeader<Icon: View>: View {
  let title: String
  let count: Int
  let tint: Color?
  let closed: Bool
  let fold: () -> Void
  let newChat: (label: String, start: () -> Void)
  let edit: (() -> Void)?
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

      Button(newChat.label, systemImage: "plus", action: newChat.start)
        .labelStyle(.iconOnly)
        .font(.body.weight(.semibold))
        .foregroundStyle(Palette.accent)
        .frame(width: 32, height: 32)
        .background(Palette.panel, in: .circle)
        .buttonStyle(.plain)
    }
    .font(.subheadline.weight(.semibold))
    .foregroundStyle(Palette.muted)
    .textCase(nil)
  }
}

struct ArchivedView: View {
  @Environment(AppModel.self) private var app
  @State private var archived = Resource<[Ticket]>()

  var body: some View {
    List(archived.value ?? []) { item in
      NavigationLink(value: Route.conversation(item.key)) { ConversationRow(item: item) }
        .listRowBackground(Palette.panel)
        .conversationMenu(item)
        .swipeActions {
          Button("Unarchive", systemImage: "tray.and.arrow.up") {
            app.archive(item.key, false)
            archived.set((archived.value ?? []).filter { $0.key != item.key })
          }
          .tint(Palette.accent)
        }
    }
    .listScreen()
    .pageTitle("Archived")
    .overlay { ResourceStatus(resource: archived, failure: "Couldn't load", ghosted: true) }
    .task { await archived.load(app.client) { try await $0.archived() } }
  }
}
