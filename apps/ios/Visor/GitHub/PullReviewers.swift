import SwiftUI
import VisorKit

struct PullReviewersSection: View {
  @Environment(AppModel.self) private var app
  let repository: String
  let detail: GithubPullDetail
  let changed: () async -> Void
  @State private var picking = false
  @State private var removing: GithubReviewer?

  private var open: Bool { detail.pull.state == .open }

  var body: some View {
    if !detail.reviewers.isEmpty || open {
      Section {
        if detail.reviewers.isEmpty { Text("No reviewers yet.").foregroundStyle(Palette.dim) }

        ForEach(detail.reviewers) { reviewer in
          row(reviewer)
            .iconSwipeActions {
              if open && reviewer.state == .requested {
                Button("Remove", systemImage: "person.badge.minus", role: .destructive) { removing = reviewer }
                  .swipe(.destroy)
              } else if open {
                Button("Ask again", systemImage: "arrow.clockwise") {
                  Task { await change(.request, reviewer.login, team: reviewer.team) }
                }
                .swipe(.other)
              }
            }
            .swipeRowBackground(row: reviewer.id, of: detail.reviewers.map(\.id))
            .confirmationDialog(
              "Take back the review request for \(Self.name(reviewer))?", isPresented: $removing.presents(reviewer),
              titleVisibility: .visible
            ) {
              Button("Remove reviewer", role: .destructive) {
                Task { await change(.remove, reviewer.login, team: reviewer.team) }
              }
            }
        }
      } header: {
        HStack {
          Text("Reviewers")
          Spacer()

          if open {
            Button("Request", systemImage: "person.badge.plus") { picking = true }
              .labelStyle(.iconOnly)
              .accessibilityLabel("Request a reviewer")
          }
        }
        .sheet(isPresented: $picking) {
          ReviewerPickerSheet(repository: repository, detail: detail, changed: changed)
        }
      }
      .listRowBackground(Palette.panel)
    }
  }

  private static func name(_ reviewer: GithubReviewer) -> String {
    reviewer.team.map { "the \($0) team" } ?? reviewer.login
  }

  private func row(_ reviewer: GithubReviewer) -> some View {
    HStack(spacing: 10) {
      if reviewer.team != nil {
        Image(systemName: "person.3").foregroundStyle(Palette.dim).frame(width: 24)
      } else {
        PersonPhoto(name: reviewer.login, photo: reviewer.avatar, source: .github, size: 24)
      }

      Text(reviewer.team.map { "\($0) team" } ?? reviewer.login).foregroundStyle(Palette.text)

      Spacer()

      Text(PullView.reviewLabel(reviewer.state)).font(.caption.weight(.semibold))
        .foregroundStyle(PullView.reviewTint(reviewer.state))
    }
  }

  private func change(_ action: GithubReviewerAction, _ login: String, team: String?) async {
    let what =
      action == .request ? "Couldn't ask \(login) to review" : "Couldn't take back the review request for \(login)"
    let done: Void? = await app.attempt(what) {
      try await $0.changeReviewer(repository, detail.pull.number, action, login: login, team: team)
    }

    if done != nil { await changed() }
  }
}

private struct ReviewerPickerSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let repository: String
  let number: Int
  let taken: Set<String>
  let changed: () async -> Void
  @State private var chosen: Set<String>
  @State private var query = ""
  @State private var people = Resource<[GithubReviewerCandidate]>()
  @State private var busy: Set<String> = []

  init(repository: String, detail: GithubPullDetail, changed: @escaping () async -> Void) {
    let choices = detail.reviewerChoices

    self.repository = repository
    number = detail.pull.number
    taken = choices.taken
    self.changed = changed
    _chosen = State(initialValue: choices.chosen)
  }

  private var found: [GithubReviewerCandidate] { (people.value ?? []).filter { !taken.contains($0.login) } }

  var body: some View {
    NavigationStack {
      List {
        ForEach(found) { person in
          Button {
            Task { await toggle(person.login) }
          } label: {
            HStack(spacing: 10) {
              PersonPhoto(name: person.login, photo: person.avatar, source: .github, size: 28)
              VStack(alignment: .leading, spacing: 1) {
                Text(person.login).foregroundStyle(Palette.text)
                if person.suggested { Text("Suggested").font(.caption).foregroundStyle(Palette.dim) }
              }
              Spacer()

              if busy.contains(person.login) {
                ProgressView()
              } else if chosen.contains(person.login) {
                Image(systemName: "checkmark").foregroundStyle(Palette.accent)
              }
            }
          }
          .disabled(busy.contains(person.login))
          .accessibilityAddTraits(chosen.contains(person.login) ? .isSelected : [])
        }
        .listRowBackground(Palette.panel)
      }
      .scrollContentBackground(.hidden)
      .navigationTitle("Request a reviewer")
      .navigationBarTitleDisplayMode(.inline)
      .searchBar { SearchField("Search people", text: $query) }
      .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
      .overlay {
        if people.value != nil, found.isEmpty {
          ContentUnavailableView("Nobody matches", systemImage: "person.crop.circle.badge.questionmark")
        } else {
          ResourceStatus(resource: people, failure: "Can't search people")
        }
      }
      .task(id: query) {
        let typed = query.trimmingCharacters(in: .whitespaces)

        await people.load(after: typed.isEmpty ? .zero : LinkSearch.pause, app.client) {
          try await $0.reviewerCandidates(repository, number, query: typed)
        }
      }
    }
    .presentationDetents([.medium, .large])
    .failureAlert()
  }

  private func toggle(_ login: String) async {
    let asking = !chosen.contains(login)

    busy.insert(login)

    defer { busy.remove(login) }

    let done: Void? = await app.attempt(
      asking ? "Couldn't ask \(login) to review" : "Couldn't take back the review request for \(login)"
    ) {
      try await $0.changeReviewer(repository, number, asking ? .request : .remove, login: login, team: nil)
    }

    guard done != nil else { return }

    if asking { chosen.insert(login) } else { chosen.remove(login) }

    await changed()
  }
}
