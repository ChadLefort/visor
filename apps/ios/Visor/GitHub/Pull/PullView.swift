import SwiftUI
import VisorKit

struct PullView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL
  let repository: String
  let number: Int
  @State private var pull = Resource<GithubPullDetail>()
  @State private var showsChecks = false
  @State private var reviewing = false
  @State private var merging: PullMergeChoice?
  @State private var closing = false
  @State private var changing = false
  @State private var mergeNote: String?
  @State private var describing = false
  @State private var asking = false

  var body: some View {
    CardList { sections }
      .pageTitle(number.issueReference, more: detail?.pull.title)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItemGroup(placement: .topBarTrailing) {
          let link = detail.flatMap { URL(string: $0.pull.url) }

          Menu {
            NewPaneButton()

            if detail?.pull.state == .open {
              Button("Comment", systemImage: "text.bubble") {
                app.pullComment = PullCommentRequest(repository: repository, number: number) { await load() }
              }
            }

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
      .ringRefreshable { await refresh() }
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
          PullMergeSheet(
            plan: PullMergePlan(repository: repository, detail: detail, merge: merge, choice: choice)
          ) { outcome in
            mergeNote = outcome.note
            await load()
          }
        }
      }
      .onDisappear {
        if app.pullComment?.key == PullReviewDrafts.key(repository, number) { app.pullComment = nil }
      }
  }

  @ViewBuilder
  private var sections: some View {
    if let detail {
      header(detail)

      SwipeCard(inset: 46) {
        NavigationLink(value: Route.pullFiles(repository, number)) {
          HStack(spacing: 10) {
            Image(systemName: "doc.text.magnifyingglass")
              .foregroundStyle(Palette.muted)
              .frame(width: 20)
              .accessibilityHidden(true)
            Text("Files changed").foregroundStyle(Palette.text)
            Spacer()
            Text("+\(detail.pull.additions)").foregroundStyle(Palette.green)
            Text("−\(detail.pull.deletions)").foregroundStyle(Palette.red)
            RowChevron()
          }
          .font(.mono(14))
        }
        .buttonStyle(CardRowStyle())
        .accessibilityIdentifier("pull-files")

        checks(detail)
      }

      PullReviewersSection(detail: detail) { await load() }

      PullLabelsSection(repository: repository, detail: detail) { await load() }

      if let stack = detail.stack { PullStackSection(repository: repository, number: number, stack: stack) }

      HStack {
        Text("Description")
        Spacer()

        if detail.pull.editable == true {
          Button("Edit") { describing = true }
            .font(.subheadline)
            .buttonStyle(.borderless)
            .foregroundStyle(Palette.accent)
            .accessibilityLabel("Edit description")
        }
      }
      .cardTitle()
      .sheet(isPresented: $describing) {
        PullDescriptionSheet(repository: repository, number: number, body: detail.body) { await load() }
      }

      SwipeCard(inset: 16) {
        if detail.body.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
          Text("No description.").foregroundStyle(Palette.dim).cardRowSurface()
        } else {
          GitHubText(text: detail.body, images: .github(repository: repository, number: number)).cardRowSurface()
        }
      }

      if !detail.comments.isEmpty {
        PullComments(comments: detail.comments, images: .github(repository: repository, number: number))
      }

      if let mergeNote, detail.pull.state == .open {
        SwipeCard(inset: 16) {
          Text(mergeNote).foregroundStyle(Palette.dim).cardRowSurface()
        }
      }

      LinkedChats(target: .pull(url: detail.pull.url))
    } else if pull.loading {
      GhostCardSections(label: "Loading the pull request", rows: [2, 3, 1])
    }
  }

  private func header(_ detail: GithubPullDetail) -> some View {
    let pull = detail.pull

    return SwipeCard(inset: 16) {
      VStack(alignment: .leading, spacing: 10) {
        HStack(spacing: 8) {
          PullStatusMenu(detail: detail, busy: changing) {
            merging = detail.merge.map { PullMergeChoice(head: $0.head) }
          } change: { action in
            if action == .close { closing = true } else { Task { await change(action) } }
          }
          .pullCloseConfirmation(number, isPresented: $closing) { Task { await change(.close) } }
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
      .cardRowSurface()
    }
  }

  @ViewBuilder
  private func checks(_ detail: GithubPullDetail) -> some View {
    if detail.checks.isEmpty {
      HStack(spacing: 10) {
        Image(systemName: "checkmark.circle").frame(width: 20).accessibilityHidden(true)
        Text("No checks on the latest commit")
      }
      .foregroundStyle(Palette.dim)
      .cardRowSurface()
    } else {
      Button {
        withAnimation(.snappy) { showsChecks.toggle() }
      } label: {
        HStack(spacing: 10) {
          PullChecksSummary(detail: detail)
          RowChevron().rotationEffect(.degrees(showsChecks ? 90 : 0))
        }
      }
      .buttonStyle(CardRowStyle())
      .accessibilityIdentifier("pull-checks")
      .accessibilityValue(showsChecks ? "Expanded" : "Collapsed")

      if showsChecks {
        PullCheckRows(repository: repository, checks: detail.checks)
      }
    }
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
        Text("Ask Visor").fixedSize().frame(maxWidth: .infinity)
      }
      .glassButton()
      .disabled(asking)
      .accessibilityIdentifier("pull-ask-visor")

      // Handed to the system, so the GitHub app takes it when it's installed.
      if let link = URL(string: pull.url) {
        Button {
          openURL(link)
        } label: {
          Text("GitHub").fixedSize().frame(maxWidth: .infinity)
        }
        .glassButton()
      }

      if pull.state == .open {
        Button {
          reviewing = true
        } label: {
          Text("Review").fixedSize().frame(maxWidth: .infinity)
        }
        .glassButton(prominent: true)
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

    if await app.changePull(repository, number, action) { await load() }
  }

  private func refresh() async {
    await pull.load(app.client) { _ in try await app.queries.refreshPull(repository, number) }
  }

  private func load() async {
    await pull.load(app.client) { _ in try await app.queries.fetch(GitHubService.pull(repository, number)) }
  }
}
