import SwiftUI
import VisorKit

enum PullReviewers {
  static func name(_ reviewer: GithubReviewer) -> String {
    reviewer.team.map { "the \($0) team" } ?? reviewer.login
  }

  static func change(
    _ action: GithubReviewerAction, _ login: String, team: String?, on pull: GithubPull, _ app: AppModel
  ) async -> Bool {
    let what =
      action == .request ? "Couldn't ask \(login) to review" : "Couldn't take back the review request for \(login)"
    let done: Void? = await app.attempt(
      what, GitHubService.changeReviewer(pull.repository, pull.number, action, login: login, team: team))

    return done != nil
  }
}

#if os(iOS)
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
        HStack {
          Text("Reviewers")
          Spacer()

          if open {
            Button("Request", systemImage: "person.badge.plus") { picking = true }
              .labelStyle(.iconOnly)
              .buttonStyle(.borderless)
              .foregroundStyle(Palette.accent)
              .accessibilityLabel("Request a reviewer")
          }
        }
        .cardTitle()
        .sheet(isPresented: $picking) {
          ReviewerPickerSheet(repository: repository, detail: detail, changed: changed)
        }

        SwipeCard(inset: 50) {
          if detail.reviewers.isEmpty { Text("No reviewers yet.").foregroundStyle(Palette.dim).cardRowSurface() }

          ForEach(detail.reviewers) { reviewer in
            row(reviewer)
              .cardRowSurface()
              .iconSwipeActions {
                if open && reviewer.state == .requested {
                  Button("Remove", systemImage: "person.badge.minus") { removing = reviewer }
                    .swipe(.destroy)
                } else if open {
                  Button("Ask again", systemImage: "arrow.clockwise") {
                    Task { await change(.request, reviewer.login, team: reviewer.team) }
                  }
                  .swipe(.other)
                }
              }
              .pointerMenu {
                if open && reviewer.state == .requested {
                  Button("Remove reviewer", systemImage: "person.badge.minus") { removing = reviewer }
                } else if open {
                  Button("Ask again", systemImage: "arrow.clockwise") {
                    Task { await change(.request, reviewer.login, team: reviewer.team) }
                  }
                }
              }
              .confirmationDialog(
                "Take back the review request for \(PullReviewers.name(reviewer))?",
                isPresented: $removing.presents(reviewer),
                titleVisibility: .visible
              ) {
                Button("Remove reviewer", role: .destructive) {
                  Task { await change(.remove, reviewer.login, team: reviewer.team) }
                }
              }
          }
        }
      }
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

        Text(reviewer.state.label).font(.caption.weight(.semibold))
          .foregroundStyle(reviewer.state.tint)
      }
    }

    private func change(_ action: GithubReviewerAction, _ login: String, team: String?) async {
      if await PullReviewers.change(action, login, team: team, on: detail.pull, app) { await changed() }
    }
  }

  struct ReviewerPickerSheet: View {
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
                  MascotDashes(color: Palette.accent)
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
        .scrollEdgeFades()
        .navigationTitle("Request a reviewer")
        .inlineBarTitle()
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
            try await GitHubService.reviewerCandidates(repository, number, query: typed).run(on: $0)
          }
        }
      }
      .drawer()
      .failureAlert()
    }

    private func toggle(_ login: String) async {
      let asking = !chosen.contains(login)

      busy.insert(login)

      defer { busy.remove(login) }

      let done: Void? = await app.attempt(
        asking ? "Couldn't ask \(login) to review" : "Couldn't take back the review request for \(login)",
        GitHubService.changeReviewer(repository, number, asking ? .request : .remove, login: login, team: nil))

      guard done != nil else { return }

      if asking { chosen.insert(login) } else { chosen.remove(login) }

      await changed()
    }
  }
#endif
