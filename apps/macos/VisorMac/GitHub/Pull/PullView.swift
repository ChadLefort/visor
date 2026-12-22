import SwiftUI
import VisorKit

struct PullView: View {
  enum Tab: String, CaseIterable {
    case conversation = "Conversation"
    case files = "Files"
    case checks = "Checks"
  }

  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL
  let repository: String
  let number: Int
  @State private var model: PullFilesModel
  @State private var tab: Tab
  @State private var reviewing = false
  @State private var closing = false
  @State private var changing = false
  @State private var mergeNote: String?
  @State private var asking = false
  @State private var guiding = false
  @State private var pane: CGFloat = 0
  @State private var expanded = false
  @AppStorage("pullDiffLayout") private var layout = DiffLayout.unified

  init(repository: String, number: Int) {
    self.init(repository: repository, number: number, tab: .conversation)
  }

  init(repository: String, number: Int, tab: Tab) {
    self.repository = repository
    self.number = number
    _model = State(initialValue: PullFilesModel(repository, number))
    _tab = State(initialValue: tab)
  }

  var body: some View {
    Group {
      if let detail {
        switch tab {
        case .conversation:
          DetailPage {
            top(detail)
          } main: {
            PullFeed(model: model)
          } aside: {
            PullAside(model: model, detail: detail, mergeNote: mergeNote) { tab = .checks }
          }
          .ringRefreshable { await refresh() }
        case .files:
          VStack(alignment: .leading, spacing: DesktopPage.gap) {
            if !expanded { top(detail) }
            files(detail)
          }
          .detailColumn(bottom: Space.lg)
          .onExitCommand { expanded = false }
        case .checks:
          VStack(alignment: .leading, spacing: DesktopPage.gap) {
            if !expanded { top(detail) }
            PullChecksView(repository: repository, checks: detail.checks, expanded: $expanded) {
              await model.loadPull(app)
            }
            .frame(maxHeight: .infinity, alignment: .top)
          }
          .detailColumn(bottom: Space.lg)
          .onExitCommand { expanded = false }
        }
      } else if model.pull.loading {
        DetailPage {
          ghostTop
        } main: {
          ghost
        } aside: {
          BoardCard(symbol: nil, title: "Reviewers") { BoardCardGhostRows(count: 2, wave: 4) }
          BoardCard(symbol: nil, title: "Checks") { BoardCardGhostRows(count: 3, wave: 6) }
        }
      }
    }
    // oxlint-disable-next-line visor/comments -- NSSplitView gives a column at least its content's minimum height
    // Files and Checks fill the page instead of scrolling it, and a heading taller than the window would push the window up.
    .frame(minWidth: 0, maxWidth: .infinity, minHeight: 0, maxHeight: .infinity, alignment: .top)
    .onGeometryChange(for: CGFloat.self) {
      $0.size.width
    } action: {
      pane = $0
    }
    .pageTitle(repository, subtitle: "Pull request \(number.issueReference)")
    .overlay { ResourceStatus(resource: model.pull, failure: "Can't read \(number.issueReference)", ghosted: true) }
    .task {
      await model.showPull(app)

      if model.diff.value == nil { await model.loadDiff(app) }
    }
    .task(id: tab) { if tab == .files, model.diff.value == nil { await model.loadDiff(app) } }
  }

  private func top(_ detail: GithubPullDetail) -> some View {
    VStack(alignment: .leading, spacing: DesktopPage.gap) {
      crumbs

      DetailHeading(
        reference: number.issueReference, title: detail.pull.title, stackActions: narrow
      ) {
        facts(detail)
      } actions: {
        actions(detail)
      }

      UnderlineTabs(label: "Pull request sections", selection: $tab, choices: Tab.allCases.map(choice))
        .padding(.top, Space.xxs)
    }
  }

  private func files(_ detail: GithubPullDetail) -> some View {
    VStack(spacing: 0) {
      filesBar(detail)
        .padding(.horizontal, Space.lg)
        .frame(minHeight: 56)
        .overlay(alignment: .bottom) { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }

      PullFilesColumn(model: model, detail: detail, layout: layout)
    }
    .frame(maxHeight: .infinity, alignment: .top)
    .boardCard()
  }

  private func filesBar(_ detail: GithubPullDetail) -> some View {
    ViewThatFits(in: .horizontal) {
      filesBar(detail, hint: "Select lines to comment. Comments wait until you submit the review.", counts: true)
      filesBar(detail, hint: "Select lines to comment", counts: true)
      filesBar(detail, hint: "Select lines to comment", counts: false)
      filesBar(detail, hint: nil, counts: false)
    }
  }

  private func filesBar(_ detail: GithubPullDetail, hint: String?, counts: Bool) -> some View {
    HStack(spacing: Space.md) {
      if let hint {
        Label(hint, systemImage: "plus.bubble").font(.system(size: 13)).foregroundStyle(Palette.muted).fixedSize()
      }

      Spacer(minLength: Space.sm)

      if counts, let files = model.files {
        Text("\(model.viewed.count) of \(files.count) viewed").font(.system(size: 13)).foregroundStyle(Palette.muted)
          .fixedSize()
      }

      DeskSegments(
        label: "Diff layout", selection: $layout, choices: [(.unified, "Unified"), (.split, "Side by side")])

      Button("Guided review", systemImage: "list.number") {
        Task {
          guiding = true
          await app.chat(about: detail, guided: true)
          guiding = false
        }
      }
      .buttonStyle(BoardButtonStyle(small: true))
      .fixedSize()
      .disabled(guiding)
      .help("Ask Visor to walk you through these changes")

      ExpandButton(expanded: $expanded)
    }
  }

  @ViewBuilder private var ghostTop: some View {
    crumbs

    DetailHeading(reference: number.issueReference, title: GhostSamples.line(0)) {
      Text("Open  someone wants to merge ghost-branch into main  +10 −2").lineLimit(1)
    }
    .ghost(0, label: "Loading the pull request")
  }

  private var crumbs: some View {
    PageCrumbs(
      root: "GitHub", open: { app.show(Place.github.path) }, middle: Text(repository).font(.mono(14)),
      current: Text(number.issueReference))
  }

  @ViewBuilder private var ghost: some View {
    BoardCard(symbol: "text.alignleft", title: "Description") { BoardCardGhostRows(count: 2, wave: 1) }
    BoardCard(symbol: "bubble.left.and.bubble.right", title: "Conversation") { BoardCardGhostRows(count: 2, wave: 3) }
  }

  private var narrow: Bool { pane > 0 && pane < 780 }

  @ViewBuilder
  private func actions(_ detail: GithubPullDetail) -> some View {
    RefreshButton { await refresh() }

    Button("Ask Visor", systemImage: "bubble.left") {
      Task {
        asking = true
        await app.chat(about: detail, guided: false)
        asking = false
      }
    }
    .buttonStyle(ToolbarButtonStyle())
    .hint("Ask Visor")
    .disabled(asking)

    if let link = URL(string: detail.pull.url) {
      Button {
        openURL(link)
      } label: {
        Label {
          Text("GitHub")
        } icon: {
          Image("Brand-Github").renderingMode(.template)
        }
      }
      .buttonStyle(ToolbarButtonStyle())
      .hint("Open on GitHub")
    }

    if detail.pull.state == .open {
      let pending = app.reviewDrafts.comments(model.draftKey).count

      Button(pending > 0 ? "Review (\(pending))" : "Review", systemImage: "pencil.line") { reviewing.toggle() }
        .buttonStyle(ToolbarButtonStyle(prominent: true))
        .help("Submit a review")
        .anchoredPopover(isPresented: $reviewing, arrowEdge: .bottom) {
          PullReviewPopover(
            repository: repository, number: number, head: detail.merge?.head ?? "",
            ownPull: detail.viewer == detail.pull.author
          ) {
            reviewing = false
            await model.loadPull(app)
          }
        }
    }
  }

  private func choice(_ tab: Tab) -> UnderlineTabs<Tab>.Choice {
    switch tab {
    case .conversation:
      .init(value: tab, title: tab.rawValue, symbol: "bubble.left", count: model.pull.value?.comments.count)
    case .files: .init(value: tab, title: tab.rawValue, symbol: "doc.text", count: model.files?.count)
    case .checks: .init(value: tab, title: tab.rawValue, symbol: "checklist", count: model.pull.value?.checks.count)
    }
  }

  private func facts(_ detail: GithubPullDetail) -> some View {
    let pull = detail.pull

    return Group {
      PullStatusPopover(repository: repository, detail: detail, busy: changing) { action in
        if action == .close { closing = true } else { Task { await change(action) } }
      } merged: { outcome in
        mergeNote = outcome.note
        await model.loadPull(app)
      }
      .pullCloseConfirmation(number, isPresented: $closing) { Task { await change(.close) } }

      if pull.conflicts { StagePill(label: "Conflicts", stage: "stopped") }

      HStack(spacing: Space.xs) {
        Button("Copy branch", systemImage: "doc.on.doc") { Clipboard.copy(pull.branch) }
          .hint("Copy branch name")

        if let link = URL(string: pull.url) {
          Button("Copy link", systemImage: "link") { Clipboard.copy(link) }
            .hint("Copy link")
        }
      }
      .labelStyle(.iconOnly)
      .buttonStyle(HoverRowStyle(radius: 6))

      HStack(spacing: Space.xxs) {
        Text(pull.author).fontWeight(.semibold).foregroundStyle(Palette.text)
        Text("wants to merge")
      }
      .lineLimit(1)

      BranchChip(name: pull.branch)

      HStack(spacing: Space.xxs) {
        Text("into")
        BranchChip(name: pull.base)
      }
      .lineLimit(1)

      DiffStat(additions: pull.additions, deletions: pull.deletions)

      if let stack = detail.stack, let part = stack.pulls.first(where: { $0.number == number }) {
        Label("\(part.position)/\(stack.pulls.count)", systemImage: "square.3.layers.3d")
          .help("Part \(part.position) of stack \(stack.number.issueReference)")
      }

      Text("updated \(pull.updated.ago)").foregroundStyle(Palette.dim).lineLimit(1)
    }
  }

  private var detail: GithubPullDetail? { model.pull.value }

  private func refresh() async {
    await model.loadPull(app)

    if tab == .files { await model.loadDiff(app) }
  }

  private func change(_ action: GithubPullStatusAction) async {
    changing = true

    defer { changing = false }

    if await app.changePull(repository, number, action) { await model.loadPull(app) }
  }
}
