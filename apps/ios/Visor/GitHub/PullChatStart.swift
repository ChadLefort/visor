import VisorKit

extension AppModel {
  func chat(about detail: GithubPullDetail, guided: Bool) async {
    let pull = detail.pull
    let linked = LinkedChats.linked(dashboard?.conversations ?? [], to: .pull(url: pull.url))
    let existing = guided ? linked.first(where: PullChat.isGuidedReview) : linked.max { $0.updated < $1.updated }

    if let existing {
      path.append(.conversation(existing.key))

      return
    }

    let folder = PullChat.folder(pull.repository, in: dashboard?.projects ?? [])
    let started: StartedChat? = await attempt(guided ? "Couldn't start the guided review" : "Couldn't start a chat") {
      client in
      let review = try await client.pullReview(pull.repository, pull.number)

      return try await client.startChat(PullChat.chat(detail, review: review, guided: guided, folder: folder))
    }

    if let started { path.append(.conversation(started.key)) }
  }
}
