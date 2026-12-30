import SwiftUI
import VisorKit

@Observable
final class PullPicks {
  private(set) var picked: Set<String>
  private(set) var busy: Set<String> = []
  var query = ""

  init(picked: Set<String>) { self.picked = picked }

  var typed: String { query.trimmingCharacters(in: .whitespaces) }

  func toggle(
    _ name: String, send: (_ on: Bool) async -> Bool, changed: () async -> Void
  ) async {
    let on = !picked.contains(name)

    busy.insert(name)

    defer { busy.remove(name) }

    guard await send(on) else { return }

    if on { picked.insert(name) } else { picked.remove(name) }

    await changed()
  }
}

@Observable
final class PullLabelPicks {
  let picks: PullPicks
  let all = Resource<[GithubLabel]>()
  private let repository: String
  private let number: Int

  init(repository: String, number: Int, labels: [GithubLabel]) {
    self.repository = repository
    self.number = number
    picks = PullPicks(picked: Set(labels.map(\.name)))
  }

  var shown: [GithubLabel] {
    let typed = picks.typed

    return (all.value ?? []).filter { typed.isEmpty || $0.name.localizedStandardContains(typed) }
  }

  func load(_ app: AppModel) async {
    await all.load(app.client) { _ in try await app.queries.fetch(GitHubService.labels(self.repository)) }
  }

  func toggle(_ name: String, _ app: AppModel, changed: () async -> Void) async {
    await picks.toggle(
      name,
      send: { on in
        let done: Void? = await app.attempt(
          on ? "Couldn't add the \(name) label" : "Couldn't take off the \(name) label",
          GitHubService.changeLabel(repository, number, on ? .add : .remove, name: name))

        return done != nil
      }, changed: changed)
  }
}

@Observable
final class PullReviewerPicks {
  let picks: PullPicks
  let people = Resource<[GithubReviewerCandidate]>()

  init(_ detail: GithubPullDetail) { picks = PullPicks(picked: detail.reviewerChoices.chosen) }

  func found(for detail: GithubPullDetail) -> [GithubReviewerCandidate] {
    let taken = detail.reviewerChoices.taken

    return (people.value ?? []).filter { !taken.contains($0.login) }
  }

  func search(for pull: GithubPull, _ app: AppModel) async {
    let typed = picks.typed

    await people.load(after: typed.isEmpty ? .zero : LinkSearch.pause, app.client) {
      try await GitHubService.reviewerCandidates(pull.repository, pull.number, query: typed).run(on: $0)
    }
  }

  func toggle(_ login: String, on pull: GithubPull, _ app: AppModel, changed: () async -> Void) async {
    await picks.toggle(
      login,
      send: { asking in
        await PullReviewers.change(asking ? .request : .remove, login, team: nil, on: pull, app)
      }, changed: changed)
  }
}
