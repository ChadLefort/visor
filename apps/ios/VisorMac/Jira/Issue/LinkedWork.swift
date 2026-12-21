import SwiftUI
import VisorKit

struct LinkedWork: View {
  @Environment(AppModel.self) private var app
  let target: LinkedChats.Target
  @State private var linking = false

  var body: some View {
    let linked = LinkedChats.linked(app.dashboard?.conversations ?? [], to: target)

    BoardCard(symbol: "bubble.left.and.text.bubble.right", title: "Linked work") {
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
        Button {
          app.path.append(.conversation(item.key))
        } label: {
          HStack(spacing: Space.sm) {
            TalkRowMark(glows: false)

            VStack(alignment: .leading, spacing: 3) {
              Text(item.summary).font(.system(size: 14)).foregroundStyle(Palette.text)
              Text("\(item.isChat ? "Chat" : "Run") · \(item.statusLine) · \(item.updated.ago)")
                .font(.system(size: 12.5)).foregroundStyle(Palette.dim)
            }
            .lineLimit(1)

            Spacer(minLength: 0)
            Image(systemName: "chevron.right").font(.system(size: 11, weight: .semibold)).foregroundStyle(Palette.dim)
          }
          .boardCardRow()
          .contentShape(.rect)
        }
        .buttonStyle(HoverRowStyle())
      }

    }
  }

  private var offer: LinkOffer {
    LinkOffer(chats: (app.dashboard?.chats ?? []).newestFirst.map(LinkChat.init))
  }

  private func rules(_ linked: [Ticket]) -> LinkRules {
    let fixed = linked.filter { item in
      switch target {
      case .ticket(let key, _): item.isRun(of: key)
      case .pull(let url): item.partPulls.contains(url)
      }
    }

    return LinkRules(
      linked: Set(linked.map { LinkChoice.id(.chat, $0.key) }), locked: Set(fixed.map { LinkChoice.id(.chat, $0.key) }))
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
