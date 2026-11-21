import SwiftUI
import VisorKit

/// The chats and runs a Jira ticket or pull request is linked to, each a tap away, and Link to
/// search the chats for more, as the web's linked items panel does.
struct LinkedChats: View {
  enum Target {
    case ticket(key: String, summary: String)
    case pull(url: String)
  }

  @Environment(AppModel.self) private var app
  let target: Target
  @State private var linking = false

  var body: some View {
    Section("Chats") {
      ForEach(linked) { item in
        Button {
          app.path.append(.conversation(item.key))
        } label: {
          LinkRow(choice: .chat(LinkChat(item)), linked: false)
        }
      }

      LinkButton { linking = true }
    }
    .listRowBackground(Palette.panel)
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
  private func through(_ item: Ticket) -> Through? {
    switch target {
    case .pull(let url):
      if item.partPulls.contains(url) { return .fixed }

      return item.pulls.contains { $0.url == url } ? .link : nil
    case .ticket(let key, _):
      if item.source == "jira" && item.key == key { return .fixed }

      return item.chatTickets.contains { $0.key == key } ? .link : nil
    }
  }

  private var linked: [Ticket] { (app.dashboard?.conversations ?? []).filter { through($0) != nil } }

  // A chat holds several tickets and pull requests, so any chat is offered.
  private var offer: LinkOffer {
    LinkOffer(chats: (app.dashboard?.chats ?? []).sorted { $0.updated > $1.updated }.map(LinkChat.init))
  }

  private var rules: LinkRules {
    LinkRules(
      linked: Set(linked.map { LinkChoice.id(.chat, $0.key) }),
      locked: Set(linked.filter { through($0) == .fixed }.map { LinkChoice.id(.chat, $0.key) }))
  }

  private func change(_ chat: LinkChat, set: Bool) async -> Bool {
    let body: ChatLinkChange =
      switch target {
      case .ticket(let key, let summary): .ticket(key: key, summary: summary, set: set)
      case .pull(let url): .pull(url: url, set: set)
      }
    let what = set ? "Couldn't link \(chat.summary)" : "Couldn't remove the link to \(chat.summary)"

    return await app.attempt(what) { try await $0.send(AppModel.path(chat.key, "links"), body) } != nil
  }
}
