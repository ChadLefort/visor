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
  @State private var shownFile: String?
  @State private var expanded = false
  @AppStorage("pullFilesTree") private var tree = true
  @AppStorage("pullDiffLayout") private var layout = DiffLayout.unified

  init(repository: String, number: Int) {
    self.init(repository: repository, number: number, tab: .conversation)
  }

  init(repository: String, number: Int, tab: Tab) {
    self.repository = repository
    self.number = number
    _model = State(initialValue: PullFilesModel(repository, number))
    #if DEBUG
      // oxlint-disable-next-line visor/comments -- -pullTab is passed by the screenshot capture script
      // For screenshots: `-pullTab Files` opens a pull request on its diff, which no link reaches yet.
      _tab = State(initialValue: UserDefaults.standard.string(forKey: "pullTab").flatMap(Tab.init) ?? tab)
    #else
      _tab = State(initialValue: tab)
    #endif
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
    .onGeometryChange(for: CGFloat.self) {
      $0.size.width
    } action: {
      pane = $0
    }
    .pageTitle(repository, subtitle: "Pull request \(number.issueReference)")
    .overlay { ResourceStatus(resource: model.pull, failure: "Can't read \(number.issueReference)", ghosted: true) }
    .task {
      await model.loadPull(app)

      if model.diff.value == nil { await model.loadDiff(app) }
    }
    .task(id: tab) { if tab == .files, model.diff.value == nil { await model.loadDiff(app) } }
  }

  private func top(_ detail: GithubPullDetail) -> some View {
    VStack(alignment: .leading, spacing: DesktopPage.gap) {
      crumbs

      DetailHeading(reference: number.issueReference, title: detail.pull.title) {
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

      HStack(spacing: 0) {
        if showsTree {
          PullFilesColumn(model: model, detail: detail, current: shownFile ?? model.files?.first?.path) {
            shownFile = $0
          }
          .focusSection()
          Rectangle().fill(Palette.borderSubtle).frame(width: 1)
        }

        PullDiffPane(model: model, layout: layout, shown: $shownFile)
          .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
          .focusSection()
      }
    }
    .frame(maxHeight: .infinity, alignment: .top)
    .boardCard()
  }

  private var showsTree: Bool { tree && wide }

  private func filesBar(_ detail: GithubPullDetail) -> some View {
    HStack(spacing: Space.md) {
      Button("Files", systemImage: "sidebar.left") { DeskMotion.panel { tree.toggle() } }
        .buttonStyle(BoardButtonStyle(height: 30))
        .disabled(!wide)
        .help(tree ? "Hide the files tree" : "Show the files tree")
        .accessibilityValue(showsTree ? "Shown" : "Hidden")

      Label("Select lines to comment. Comments wait until you submit the review.", systemImage: "plus.bubble")
        .font(.system(size: 13))
        .foregroundStyle(Palette.muted)
        .lineLimit(1)

      Spacer(minLength: Space.sm)

      if let files = model.files {
        Text("\(model.viewed.count) of \(files.count) viewed").font(.system(size: 13)).foregroundStyle(Palette.muted)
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
      .buttonStyle(BoardButtonStyle(height: 30))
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

  private var wide: Bool { DeskColumns.fit(pane) }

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
      .help("Open the pull request on GitHub")
    }

    if detail.pull.state == .open {
      let pending = app.reviewDrafts.comments(model.draftKey).count

      Button(pending > 0 ? "Review (\(pending))" : "Review", systemImage: "pencil.line") { reviewing.toggle() }
        .buttonStyle(ToolbarButtonStyle(prominent: true))
        .popover(isPresented: $reviewing, arrowEdge: .bottom) {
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
          .help("Copy the branch name")

        if let link = URL(string: pull.url) {
          Button("Copy link", systemImage: "link") { Clipboard.copy(link) }
            .help("Copy link")
        }
      }
      .labelStyle(.iconOnly)
      .buttonStyle(.plain)

      HStack(spacing: Space.xxs) {
        Text(pull.author).fontWeight(.semibold).foregroundStyle(Palette.text)
        Text("wants to merge")
        BranchChip(name: pull.branch).layoutPriority(-1)
        Text("into")
        BranchChip(name: pull.base)
      }
      .lineLimit(1)
      .layoutPriority(-1)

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
