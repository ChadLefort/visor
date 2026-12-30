import SwiftUI
import VisorKit

struct ReviewerPicker: View {
  @Environment(AppModel.self) private var app
  let detail: GithubPullDetail
  let changed: () async -> Void
  @State private var reviewers: PullReviewerPicks
  @State private var keyed: String?

  init(detail: GithubPullDetail, changed: @escaping () async -> Void) {
    self.detail = detail
    self.changed = changed
    _reviewers = State(initialValue: PullReviewerPicks(detail))
  }

  private var found: [GithubReviewerCandidate] { reviewers.found(for: detail) }

  var body: some View {
    VStack(spacing: 0) {
      PopoverSearchField(prompt: "Search people", text: Bindable(reviewers.picks).query, width: PopoverWidth.rich)
        .onSubmit {
          if let first = found.first { Task { await toggle(first.login) } }
        }

      PopoverPanel(width: PopoverWidth.rich) {
        PopoverHeading("Request a review")

        if found.isEmpty {
          PopoverNote(reviewers.people.problem ?? (reviewers.people.value == nil ? "Searching…" : "Nobody matches."))
        }

        ForEach(found) { person in
          PopoverRow(
            person.login, detail: person.suggested ? "Suggested" : nil,
            selected: reviewers.picks.picked.contains(person.login),
            highlighted: keyed == person.login
          ) {
            Task { await toggle(person.login) }
          } lead: {
            PersonPhoto(name: person.login, photo: person.avatar, source: .github, size: 20)
          } trailing: {
            if reviewers.picks.busy.contains(person.login) { LoadingRing(size: .small) }
          }
          .disabled(reviewers.picks.busy.contains(person.login))
        }
      }
    }
    .popoverKeys(found.map(\.login), highlighted: $keyed) { login in Task { await toggle(login) } }
    .task(id: reviewers.picks.query) { await reviewers.search(for: detail.pull, app) }
  }

  private func toggle(_ login: String) async {
    await reviewers.toggle(login, on: detail.pull, app, changed: changed)
  }
}

struct LabelPicker: View {
  @Environment(AppModel.self) private var app
  let changed: () async -> Void
  @State private var labels: PullLabelPicks
  @State private var keyed: String?

  init(repository: String, number: Int, labels: [GithubLabel], changed: @escaping () async -> Void) {
    self.changed = changed
    _labels = State(initialValue: PullLabelPicks(repository: repository, number: number, labels: labels))
  }

  var body: some View {
    VStack(spacing: 0) {
      PopoverSearchField(prompt: "Filter labels", text: Bindable(labels.picks).query, width: PopoverWidth.rich)
        .onSubmit {
          if let first = labels.shown.first { Task { await toggle(first) } }
        }

      PopoverPanel(width: PopoverWidth.rich) {
        PopoverHeading("Labels")

        if labels.shown.isEmpty {
          PopoverNote(labels.all.problem ?? (labels.all.value == nil ? "Reading labels…" : "No label matches."))
        }

        ForEach(labels.shown, id: \.name) { label in
          PopoverRow(
            label.name, detail: label.description.flatMap { $0.isEmpty ? nil : $0 },
            selected: labels.picks.picked.contains(label.name), highlighted: keyed == label.name
          ) {
            Task { await toggle(label) }
          } lead: {
            Circle().fill(label.color.flatMap { Color(hexString: $0) } ?? Palette.dim).frame(width: 10, height: 10)
          } trailing: {
            if labels.picks.busy.contains(label.name) { LoadingRing(size: .small) }
          }
          .disabled(labels.picks.busy.contains(label.name))
        }
      }
    }
    .popoverKeys(labels.shown.map(\.name), highlighted: $keyed) { name in
      if let label = labels.shown.first(where: { $0.name == name }) { Task { await toggle(label) } }
    }
    .task { await labels.load(app) }
  }

  private func toggle(_ label: GithubLabel) async {
    await labels.toggle(label.name, app, changed: changed)
  }
}
