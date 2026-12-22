import SwiftUI
import VisorKit

struct LinkedChats: View {
  enum Target {
    case ticket(key: String, summary: String)
    case pull(url: String)
  }

  @Environment(AppModel.self) private var app
  let target: Target
  @State private var linking = false

  var body: some View {
    Text("Chats").cardTitle()

    SwipeCard(inset: 56) {
      ForEach(linked) { item in
        Button {
          app.path.append(.conversation(item.key))
        } label: {
          LinkRow(choice: .chat(LinkChat(item)), linked: false)
        }
        .buttonStyle(CardRowStyle())
      }

      LinkButton { linking = true }
        .buttonStyle(CardRowStyle())
    }
    .sheet(isPresented: $linking) {
      LinkPicker(offer: offer, client: app.client, rules: rules) { choice, set in
        guard case .chat(let chat) = choice else { return false }

        return await change(chat, set: set)
      }
    }
  }

  private enum Through { case link, fixed }

  // A Jira run is its ticket, and a finished stacked part's pull request is its history, so neither
  // can come off; anything else points at it through a link.
  private static func through(_ item: Ticket, _ target: Target) -> Through? {
    switch target {
    case .pull(let url):
      if item.partPulls.contains(url) { return .fixed }

      return item.pulls.contains { $0.url == url } ? .link : nil
    case .ticket(let key, _):
      if item.isRun(of: key) { return .fixed }

      return item.chatTickets.contains { $0.key == key } ? .link : nil
    }
  }

  static func linked(_ conversations: [Ticket], to target: Target) -> [Ticket] {
    conversations.filter { through($0, target) != nil }
  }

  static func isFixed(_ item: Ticket, to target: Target) -> Bool { through(item, target) == .fixed }

  private var linked: [Ticket] { Self.linked(app.dashboard?.conversations ?? [], to: target) }

  private var offer: LinkOffer {
    LinkOffer(chats: (app.dashboard?.chats ?? []).newestFirst.map(LinkChat.init))
  }

  private var rules: LinkRules {
    LinkRules(
      linked: Set(linked.map { LinkChoice.id(.chat, $0.key) }),
      locked: Set(linked.filter { Self.isFixed($0, to: target) }.map { LinkChoice.id(.chat, $0.key) }))
  }

  private func change(_ chat: LinkChat, set: Bool) async -> Bool {
    let body: ChatLinkChange =
      switch target {
      case .ticket(let key, let summary): .ticket(key: key, summary: summary, set: set)
      case .pull(let url): .pull(url: url, set: set)
      }
    let what = set ? "Couldn't link \(chat.summary)" : "Couldn't remove the link to \(chat.summary)"

    return await app.attempt(what) { try await $0.link(chat.key, body) } != nil
  }
}
