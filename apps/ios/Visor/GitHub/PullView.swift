import SwiftUI
import VisorKit

struct PullView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL
  let repository: String
  let number: Int
  @State private var pull = Resource<GithubPullDetail>()
  @State private var toggled: Set<Int> = []
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var showsChecks = false
  @State private var reviewing = false
  @State private var merging: PullMergeChoice?
  @State private var closing = false
  @State private var changing = false
  @State private var mergeNote: String?
  @State private var describing = false
  @State private var asking = false

  var body: some View {
    List { sections }
      .listScreen()
      .pageTitle(number.issueReference, more: detail?.pull.title)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItemGroup(placement: .topBarTrailing) {
          let link = detail.flatMap { URL(string: $0.pull.url) }

          Menu {
            if let link {
              ShareLink(item: link)
              Button("Copy link", systemImage: "link") { UIPasteboard.general.url = link }
            }

            Button("Copy number", systemImage: "doc.on.doc") { UIPasteboard.general.string = number.issueReference }
          } label: {
            Label("More", systemImage: "ellipsis")
          }
        }
      }
      .overlay {
        ResourceStatus(resource: pull, failure: "Can't read \(number.issueReference)", ghosted: true)
      }
      .safeAreaInset(edge: .bottom) {
        if detail?.pull.state == .open { PullCommentBar(number: number) { await comment($0) } }
      }
      .refreshable { await load() }
      .task { await load() }
      .sheet(isPresented: $reviewing) {
        if let detail {
          PullReviewSheet(
            repository: repository, number: number, head: detail.merge?.head ?? "",
            ownPull: detail.viewer == detail.pull.author
          ) {
            await load()
          }
        }
      }
      .sheet(item: $merging) { choice in
        if let detail, let merge = detail.merge {
          PullMergeSheet(repository: repository, detail: detail, merge: merge, choice: choice) { outcome in
            mergeNote = outcome.note
            await load()
          }
        }
      }
  }

  @ViewBuilder
  private var sections: some View {
    if let detail {
      header(detail)

      Section {
        NavigationLink(value: Route.pullFiles(repository, number)) {
          HStack {
            Label("Files changed", systemImage: "doc.text.magnifyingglass")
            Spacer()
            Text("+\(detail.pull.additions)").foregroundStyle(Palette.green)
            Text("−\(detail.pull.deletions)").foregroundStyle(Palette.red)
          }
          .font(.mono(14))
        }
        .accessibilityIdentifier("pull-files")

        checks(detail)
      }
      .listRowBackground(Palette.panel)

      PullReviewersSection(repository: repository, detail: detail) { await load() }

      PullLabelsSection(repository: repository, detail: detail) { await load() }

      if let stack = detail.stack { stackSection(stack) }

      Section {
        if detail.body.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
          Text("No description.").foregroundStyle(Palette.dim)
        } else {
          GitHubText(text: detail.body, images: .github(repository: repository, number: number))
        }
      } header: {
        HStack {
          Text("Description")
          Spacer()

          if detail.editable == true {
            Button("Edit") { describing = true }.font(.subheadline).accessibilityLabel("Edit description")
          }
        }
        .sheet(isPresented: $describing) {
          PullDescriptionSheet(repository: repository, number: number, body: detail.body) { await load() }
        }
      }
      .listRowBackground(Palette.panel)

      if !detail.comments.isEmpty { comments(detail.comments) }

      if let mergeNote, detail.pull.state == .open {
        Text(mergeNote).foregroundStyle(Palette.dim).listRowBackground(Palette.panel)
      }

      LinkedChats(target: .pull(url: detail.pull.url))
    } else if pull.loading {
      GhostSections(label: "Loading the pull request", rows: [2, 3, 1])
    }
  }

  private func header(_ detail: GithubPullDetail) -> some View {
    let pull = detail.pull

    return Section {
      VStack(alignment: .leading, spacing: 10) {
        HStack(spacing: 8) {
          PullStatusMenu(detail: detail, busy: changing) {
            merging = detail.merge.map { PullMergeChoice(head: $0.head) }
          } change: { action in
            if action == .close { closing = true } else { Task { await change(action) } }
          }
          .confirmationDialog("Close \(number.issueReference)?", isPresented: $closing, titleVisibility: .visible) {
            Button("Close pull request", role: .destructive) { Task { await change(.close) } }
          } message: {
            Text("It stays on GitHub, and you can reopen it later.")
          }
          if pull.conflicts { StagePill(label: "Conflicts", stage: "stopped") }
          Spacer()
          Text(pull.updated.ago).font(.caption).foregroundStyle(Palette.dim)
        }

        Text(pull.title).font(.title3.weight(.semibold)).foregroundStyle(Palette.text)

        HStack(spacing: 6) {
          PersonPhoto(name: pull.author, photo: detail.authorAvatar, source: .github, size: 20)
          Text(pull.author).font(.subheadline)
          Text("in").foregroundStyle(Palette.dim)
          Text(pull.repository).font(.mono(13)).lineLimit(1)
        }
        .foregroundStyle(Palette.muted)

        HStack(spacing: 6) {
          Text(pull.branch).lineLimit(1).truncationMode(.middle)
          Image(systemName: "arrow.right").foregroundStyle(Palette.dim)
          Text(pull.base)
        }
        .font(.mono(12))
        .foregroundStyle(Palette.muted)

        actionButtons(detail)
      }
      .padding(.vertical, 4)
    }
    .listRowBackground(Palette.panel)
  }

  private func stackSection(_ stack: GithubStack) -> some View {
    Section("Stack \(stack.number.issueReference)") {
      ForEach(stack.pulls.reversed()) { part in
        let current = part.number == number

        NavigationLink(value: Route.pull(repository, part.number)) {
          HStack(alignment: .top, spacing: 10) {
            StackStep { Text("\(part.position)").font(.mono(11, weight: .bold)) }
              .accessibilityLabel("Part \(part.position) of \(stack.pulls.count)")
            PullIcon(part: part).padding(.top, 1)
            VStack(alignment: .leading, spacing: 2) {
              Text(part.title).foregroundStyle(current ? Palette.accent : Palette.text).lineLimit(2)
              let branch = Text(part.branch).font(.mono(11))

              Text("\(part.number.issueReference) · \(branch)")
                .font(.caption).foregroundStyle(Palette.dim).lineLimit(1).truncationMode(.middle)
            }
          }
        }
        .disabled(current)
        .accessibilityAddTraits(current ? .isSelected : [])
      }

      HStack(spacing: 10) {
        StackStep { Image(systemName: "arrow.triangle.branch").font(.system(size: 10, weight: .semibold)) }
        Text(stack.base).font(.mono(12)).foregroundStyle(Palette.muted)
      }
      .accessibilityElement(children: .combine)
      .accessibilityLabel("Based on \(stack.base)")
    }
    .listRowBackground(Palette.panel)
  }

  static func reviewLabel(_ state: ReviewerState) -> String {
    switch state {
    case .requested: "Waiting"
    case .approved: "Approved"
    case .changes: "Changes requested"
    case .commented: "Commented"
    }
  }

  static func reviewTint(_ state: ReviewerState) -> Color {
    switch state {
    case .requested: Palette.yellow
    case .approved: Palette.green
    case .changes: Palette.red
    case .commented: Palette.dim
    }
  }

  @ViewBuilder
  private func checks(_ detail: GithubPullDetail) -> some View {
    if detail.checks.isEmpty {
      Label("No checks on the latest commit", systemImage: "checkmark.circle").foregroundStyle(Palette.dim)
    } else {
      DisclosureGroup(isExpanded: $showsChecks) {
        ForEach(GithubCheck.byWorkflow(detail.checks), id: \.workflow) { group in
          ForEach(group.checks) { check in
            if let run = check.runId {
              NavigationLink(value: Route.run(repository, run)) { checkRow(check, workflow: group.workflow) }
            } else if let link = check.url.flatMap(URL.init(string:)) {
              Button {
                openURL(link)
              } label: {
                HStack {
                  checkRow(check, workflow: group.workflow)
                  Spacer()
                  Image(systemName: "arrow.up.right").font(.caption).foregroundStyle(Palette.dim)
                }
              }
            } else {
              checkRow(check, workflow: group.workflow)
            }
          }
        }
      } label: {
        checksSummary(detail)
      }
      .accessibilityIdentifier("pull-checks")
    }
  }

  private func checksSummary(_ detail: GithubPullDetail) -> some View {
    let states = Dictionary(grouping: detail.checks, by: \.state).sorted { $0.key.order < $1.key.order }
    let overall = detail.pull.checks

    return HStack(spacing: 10) {
      CheckMark(state: overall)
      Text("Checks").font(.mono(14)).foregroundStyle(Palette.text)
      Spacer()
      Text(states.map { "\($0.value.count) \($0.key.runLabel.lowercased())" }.joined(separator: " · "))
        .font(.mono(12)).foregroundStyle(overall == .failed ? Palette.red : Palette.dim)
    }
  }

  private func checkRow(_ check: GithubCheck, workflow: String) -> some View {
    HStack(spacing: 10) {
      CheckMark(state: check.state)
      VStack(alignment: .leading, spacing: 1) {
        Text(check.name).foregroundStyle(Palette.text)
        Text(workflow).font(.caption).foregroundStyle(Palette.dim)
      }
    }
  }

  // Comments only grow, so a comment's place keeps what was opened or folded across a refresh.
  private func comments(_ comments: [GithubComment]) -> some View {
    Section("Conversation") {
      ForEach(Array(comments.enumerated()), id: \.offset) { offset, comment in
        let folded = (comment.collapsed == true) != toggled.contains(offset)

        VStack(alignment: .leading, spacing: 8) {
          Button {
            withAnimation(.snappy) {
              if toggled.contains(offset) { toggled.remove(offset) } else { toggled.insert(offset) }
            }
          } label: {
            HStack(spacing: 8) {
              PersonPhoto(name: comment.author, photo: comment.avatar, source: .github, size: 24)
              Text(comment.author).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.text)
              if let review = comment.review {
                Text(Self.reviewLabel(review)).font(.caption.weight(.semibold)).foregroundStyle(
                  Self.reviewTint(review))
              }
              Spacer()
              Text(ISO8601.date(comment.createdAt)?.ago ?? "").font(.caption).foregroundStyle(Palette.dim)
              Image(systemName: folded ? "chevron.right" : "chevron.down").font(.caption.weight(.semibold))
                .foregroundStyle(Palette.dim)
            }
            .contentShape(.rect)
          }
          .buttonStyle(.plain)
          .accessibilityValue(folded ? "Collapsed" : "Expanded")

          if !folded {
            GitHubText(text: comment.body, images: .github(repository: repository, number: number))
          }
        }
        .padding(.vertical, 4)
      }
    }
    .listRowBackground(Palette.panel)
  }

  private func actionButtons(_ detail: GithubPullDetail) -> some View {
    let pull = detail.pull

    return HStack(spacing: 8) {
      Button {
        Task {
          asking = true
          await app.chat(about: detail, guided: false)
          asking = false
        }
      } label: {
        Text("Ask Visor").frame(maxWidth: .infinity)
      }
      .buttonStyle(.glass)
      .disabled(asking)
      .accessibilityIdentifier("pull-ask-visor")

      // Handed to the system, so the GitHub app takes it when it's installed.
      if let link = URL(string: pull.url) {
        Button {
          openURL(link)
        } label: {
          Text("GitHub").frame(maxWidth: .infinity)
        }
        .buttonStyle(.glass)
      }

      if pull.state == .open {
        Button {
          reviewing = true
        } label: {
          Text("Review").frame(maxWidth: .infinity)
        }
        .buttonStyle(.glassProminent)
        .accessibilityIdentifier("pull-review")
      }
    }
    .controlSize(.large)
    .padding(.top, 4)
  }

  private var detail: GithubPullDetail? { pull.value }

  private func change(_ action: GithubPullStatusAction) async {
    changing = true

    defer { changing = false }

    let changed: Void? = await app.attempt(PullStatusMenu.failure(action, number)) {
      try await $0.changePull(repository, number, action)
    }

    if changed != nil { await load() }
  }

  private func comment(_ body: String) async -> Bool {
    let sent: Void? = await app.attempt("Couldn't comment on \(number.issueReference)") {
      try await $0.commentOnPull(repository, number, body)
    }

    guard sent != nil else { return false }

    await load()

    return true
  }

  private func load() async {
    await pull.load(app.client) { try await $0.pull(repository, number) }
  }
}
