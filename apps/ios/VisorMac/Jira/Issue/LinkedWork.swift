import SwiftUI
import VisorKit

struct LinkedWork: View {
  @Environment(AppModel.self) private var app
  let target: LinkedChats.Target
  @State private var linking = false
  @State private var removing: Set<String> = []

  var body: some View {
    let all = LinkedChats.linked(app.dashboard?.conversations ?? [], to: target)
    let linked = all.filter { !removing.contains($0.key) }

    BoardCard(symbol: "bubble.left.and.text.bubble.right", title: "Linked work") {
      startChat

      Button {
        linking = true
      } label: {
        Label("Link", systemImage: "plus")
          .foregroundStyle(Palette.dim)
          .quietControl(height: 28)
          .overlay { RoundedRectangle(cornerRadius: 8).strokeBorder(Palette.border, style: StrokeStyle(dash: [4, 3])) }
      }
      .help("Link a chat or run")
      .anchoredPopover(isPresented: $linking, arrowEdge: .bottom) {
        LinkPicker(offer: offer, client: app.client, rules: rules(linked)) { choice, set in
          guard case .chat(let chat) = choice else { return false }

          return await change(chat, set: set)
        }
      }
    } content: {
      if linked.isEmpty {
        Text("No chat or run is linked yet.").font(.system(size: 14)).foregroundStyle(Palette.muted)
          .boardCardRow(minHeight: 30)
      }

      ForEach(linked) { item in
        LinkedWorkRow(item: item, remove: LinkedChats.isFixed(item, to: target) ? nil : { remove(item) })
      }
    }
    .onChange(of: all.map(\.key)) { _, keys in removing.formIntersection(keys) }
  }

  @ViewBuilder private var startChat: some View {
    let projects = projects

    Group {
      if offersGeneral ? projects.isEmpty : projects.count < 2 {
        Button("Start a chat", systemImage: "plus.bubble") { start(in: projects.first) }
      } else {
        Menu("Start a chat", systemImage: "plus.bubble") {
          Section("Start a chat in") {
            if offersGeneral { Button("Chat") { start(in: nil) } }

            ForEach(projects) { project in
              Button {
                start(in: project)
              } label: {
                Text(project.name)
                Text(project.path)
              }
            }
          }
        }
        .menuStyle(.button)
        .menuIndicator(.hidden)
        .fixedSize()
      }
    }
    .labelStyle(.iconOnly)
    .buttonStyle(DrawerToolStyle(size: 28))
    .accessibilityLabel("Start a chat")
    .hint("Start a chat")
  }

  private var offersGeneral: Bool { if case .ticket = target { true } else { false } }

  private var projects: [Project] {
    let projects = app.dashboard?.projects ?? []

    guard case .pull(let url) = target else { return projects }

    let repository = PullResult(url: url)?.repository

    return projects.filter {
      ProjectGroups.repositoryName($0.path) == repository.map(ProjectGroups.repositoryName)
    }
  }

  private func start(in project: Project?) {
    let link: LinkChoice? =
      switch target {
      case .ticket(let key, let summary): .ticket(TicketResult(key: key, summary: summary))
      case .pull(let url): PullResult(url: url).map(LinkChoice.pull)
      }

    app.compose = NewChatRequest(directory: project, general: project == nil, link: link)
  }

  private var offer: LinkOffer {
    LinkOffer(chats: (app.dashboard?.chats ?? []).newestFirst.map(LinkChat.init))
  }

  private func rules(_ linked: [Ticket]) -> LinkRules {
    LinkRules(
      linked: Set(linked.map { LinkChoice.id(.chat, $0.key) }),
      locked: Set(linked.filter { LinkedChats.isFixed($0, to: target) }.map { LinkChoice.id(.chat, $0.key) }))
  }

  private func remove(_ item: Ticket) {
    removing.insert(item.key)

    Task {
      if await !change(LinkChat(item), set: false) { removing.remove(item.key) }
    }
  }

  private func change(_ chat: LinkChat, set: Bool) async -> Bool {
    let what = set ? "Couldn't link \(chat.summary)" : "Couldn't remove the link to \(chat.summary)"
    let body: ChatLinkChange =
      switch target {
      case .ticket(let key, let summary): .ticket(key: key, summary: summary, set: set)
      case .pull(let url): .pull(url: url, set: set)
      }

    return await app.attempt(what) { try await $0.link(chat.key, body) } != nil
  }
}

private struct LinkedWorkRow: View {
  @Environment(AppModel.self) private var app
  let item: Ticket
  let remove: (() -> Void)?

  var body: some View {
    HStack(spacing: Space.xxs) {
      Button {
        app.path.append(.conversation(item.key))
      } label: {
        HStack(spacing: Space.xs) {
          StatusIcon(ticket: item)

          VStack(alignment: .leading, spacing: 3) {
            Text(item.summary).font(.system(size: 14)).foregroundStyle(Palette.text)
            Text("\(item.statusLine) · \(item.updated.ago)").font(.system(size: 12.5)).foregroundStyle(Palette.dim)
          }
          .frame(maxWidth: .infinity, alignment: .leading)

          Text(item.isChat ? "Chat" : "Development").font(.system(size: 12)).foregroundStyle(Palette.muted)
            .padding(.horizontal, Space.xs)
            .frame(height: 22)
            .background(Palette.text.opacity(0.07), in: .capsule)
            .fixedSize()
        }
        .lineLimit(1)
        .boardCardRow()
        .contentShape(.rect)
      }
      .buttonStyle(HoverRowStyle(radius: Space.xs))

      if let remove {
        Button("Remove link to \(item.summary)", systemImage: "xmark", action: remove)
          .labelStyle(.iconOnly)
          .buttonStyle(DrawerToolStyle(size: 28))
          .hint("Remove link to \(item.summary)")
      }
    }
  }
}
