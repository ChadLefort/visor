import SwiftUI
import VisorKit

/// Every conversation: what needs the owner, then recent ones, snoozed and archived.
struct ChatsView: View {
  @Environment(AppModel.self) private var app
  @State private var query = ""
  @State private var showAll = false

  var body: some View {
    List {
      if let dashboard = app.dashboard {
        let open = dashboard.conversations.filter { !$0.isArchived && matches($0) }
        // Needs you's own order: the rows the server lists that are conversations here.
        let waiting = app.needRows.compactMap(\.conversation)
        let needs = waiting.compactMap { key in open.first { $0.key == key } }
        let snoozed = open.filter { $0.snoozed != nil }
        let recent = open.filter { !waiting.contains($0.key) && $0.snoozed == nil }
          .sorted { $0.updated > $1.updated }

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

        if !recent.isEmpty {
          Section {
            ForEach(recent) { row($0) }
          } header: {
            header("Recent")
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

        // Each linked instance's conversations, opened there, as the web's sidebar lists them.
        ForEach(app.linkedNow) { now in
          Section {
            if let error = now.error {
              Label(error, systemImage: "exclamationmark.triangle")
                .font(.subheadline)
                .foregroundStyle(Palette.muted)
                .listRowBackground(Palette.panel)
            }

            ForEach(now.items.filter { query.isEmpty || $0.summary.localizedStandardContains(query) }) { item in
              Button {
                app.openLinked(item, on: now.instance)
              } label: {
                LinkedItemRow(item: item)
              }
              .listRowBackground(Palette.panel)
            }
          } header: {
            header("On \(now.instance.name)", count: now.items.count)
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
              .ghost(index, label: index == 0 ? "Loading chats" : nil)
              .listRowBackground(Palette.panel)
          }
        } header: {
          header("Recent")
        }
      }
    }
    .navigationLinkIndicatorVisibility(.hidden)
    .scrollContentBackground(.hidden)
    .screenBackground()
    .refreshable { await app.refresh() }
    .navigationTitle("Chats")
    .paletteButton()
    .toolbarTitleDisplayMode(.large)
    .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .automatic))
    .toolbar {
      ToolbarItem(placement: .topBarTrailing) {
        Button("New chat", systemImage: "square.and.pencil") {
          app.path = []
        }
        .tint(Palette.text)
      }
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

  /// When a snooze ends: a time today, a weekday this week, else a date.
  static func when(_ date: Date) -> String {
    if Calendar.current.isDateInToday(date) { return date.formatted(date: .omitted, time: .shortened) }

    if date.timeIntervalSinceNow < 6 * 86_400 { return date.formatted(.dateTime.weekday(.abbreviated)) }

    return date.formatted(.dateTime.month(.abbreviated).day())
  }

  private func row(_ item: Ticket, trailing: String? = nil, icon: String? = nil) -> some View {
    NavigationLink(value: Route.conversation(item.key)) {
      ConversationRow(item: item, trailing: trailing, icon: icon)
    }
    .listRowBackground(Palette.panel)
    .swipeActions { ConversationSwipes(item: item) }
    .conversationMenu(item)
  }
}

struct ConversationRow: View {
  let item: Ticket
  var trailing: String?
  var icon: String?

  var body: some View {
    HStack(spacing: 10) {
      if let icon {
        Image(systemName: icon).foregroundStyle(Palette.dim).frame(width: 20)
      } else {
        StatusIcon(ticket: item)
      }

      if let key = item.shownKey {
        Text(key).font(.mono(14)).foregroundStyle(Palette.dim)
      }

      Text(item.summary).foregroundStyle(Palette.text).lineLimit(1)

      Spacer(minLength: 0)

      if let trailing {
        Text(trailing).font(.subheadline).foregroundStyle(Palette.dim)
      }
    }
  }
}

/// Archived conversations a page at a time, from `/api/conversations/archived`.
struct ArchivedView: View {
  @Environment(AppModel.self) private var app
  @State private var items: [Ticket] = []
  @State private var failure: String?

  nonisolated struct Page: Decodable { let items: [Ticket] }

  var body: some View {
    List(items) { item in
      NavigationLink(value: Route.conversation(item.key)) { ConversationRow(item: item) }
        .listRowBackground(Palette.panel)
        .conversationMenu(item)
        .swipeActions {
          Button("Unarchive", systemImage: "tray.and.arrow.up") {
            app.archive(item.key, false)
            items.removeAll { $0.key == item.key }
          }
          .tint(Palette.accent)
        }
    }
    .scrollContentBackground(.hidden)
    .screenBackground()
    .navigationTitle("Archived")
    .overlay {
      if let failure {
        ContentUnavailableView("Couldn't load", systemImage: "exclamationmark.triangle", description: Text(failure))
      }
    }
    .task {
      do {
        items = try await app.client?.get("/api/conversations/archived", as: Page.self).items ?? []
        failure = nil
      } catch {
        failure = error.localizedDescription
      }
    }
  }
}
