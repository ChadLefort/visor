import VisorKit

extension AppModel {
  func chat(about detail: GithubPullDetail, guided: Bool) async {
    let pull = detail.pull
    let navigation = navigation
    let open = LinkedChats.linked(dashboard?.conversations ?? [], to: .pull(url: pull.url))
    let what = guided ? "Couldn't start the guided review" : "Couldn't start a chat"
    let archived: [Ticket]? = await attempt(what) { try await ChatsService.archived(linkedTo: pull.url).run(on: $0) }

    guard let archived else { return }

    let linked = open + archived.filter { item in !open.contains { $0.key == item.key } }
    let guide = linked.first { PullChat.isGuidedReview($0, of: pull.url) }
    let existing = guided ? guide : linked.max { $0.updated < $1.updated }

    if let existing {
      navigation.paths[navigation.shown(among: tabs), default: []].append(.conversation(existing.key))

      return
    }

    let started: StartedChat? = await attempt(what) { client in
      let chat = try await GitHubService.pullChat(pull.repository, pull.number, guided: guided).run(on: client)

      return try await client.startChat(chat.start(about: pull, guided: guided))
    }

    if let started {
      navigation.paths[navigation.shown(among: tabs), default: []].append(.conversation(started.key))
    }
  }
}
