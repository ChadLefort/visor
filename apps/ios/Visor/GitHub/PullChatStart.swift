import VisorKit

extension AppModel {
  func chat(about detail: GithubPullDetail, guided: Bool) async {
    let pull = detail.pull
    let open = LinkedChats.linked(dashboard?.conversations ?? [], to: .pull(url: pull.url))
    let what = guided ? "Couldn't start the guided review" : "Couldn't start a chat"
    let archived: [Ticket]? = await attempt(what) { try await $0.archived(linkedTo: pull.url) }

    guard let archived else { return }

    let linked = open + archived.filter { item in !open.contains { $0.key == item.key } }
    let existing = guided ? linked.first(where: PullChat.isGuidedReview) : linked.max { $0.updated < $1.updated }

    if let existing {
      path.append(.conversation(existing.key))

      return
    }

    let folder = PullChat.folder(pull.repository, in: dashboard?.projects ?? [])
    let started: StartedChat? = await attempt(what) { client in
      let review = try await client.pullReview(pull.repository, pull.number)

      return try await client.startChat(PullChat.chat(detail, review: review, guided: guided, folder: folder))
    }

    if let started { path.append(.conversation(started.key)) }
  }
}
