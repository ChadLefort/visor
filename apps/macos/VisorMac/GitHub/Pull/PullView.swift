import SwiftUI
import VisorKit

struct PullView: View {
  enum Tab: String, CaseIterable {
    case conversation = "Conversation"
    case files = "Files"
    case checks = "Checks"

    var symbol: String {
      switch self {
      case .conversation: "bubble.left"
      case .files: "doc.text"
      case .checks: "checklist"
      }
    }
  }

  @Environment(AppModel.self) private var app
  let repository: String
  let number: Int
  @State private var model: PullFilesModel
  @State private var tab: Tab
  @State private var closing = false
  @State private var changing = false
  @State private var mergeNote: String?
  @State private var guiding = false
  @State private var expanded = false
  @AppStorage(DiffLayout.pullKey) private var layout = DiffLayout.unified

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
    // oxlint-disable-next-line visor/comments -- NavigationStack pushes a new page in when its root changes which views it is made of
    // One view for every tab, or the navigation stack slides each of them in like a page of its own.
    FilledSpace(anchor: .top) {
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
          .detailColumn(bottom: Space.lg, full: expanded)
          .onExitCommand { expanded = false }
        case .checks:
          VStack(alignment: .leading, spacing: DesktopPage.gap) {
            if !expanded { top(detail) }
            PullChecksView(repository: repository, checks: detail.checks, expanded: $expanded) {
              await model.loadPull(app)
            }
            .frame(maxHeight: .infinity, alignment: .top)
          }
          .detailColumn(bottom: Space.lg, full: expanded)
          .onExitCommand { expanded = false }
        }
      } else if model.pull.loading {
        PullGhost(repository: repository, number: number, tab: tab)
      }
    }
    .pageTitle(repository, subtitle: "Pull request \(number.issueReference)")
    .overlay { ResourceStatus(resource: model.pull, failure: "Can't read \(number.issueReference)", ghosted: true) }
    .task {
      if model.diff.value == nil { await model.load(app) } else { await model.showPull(app) }
    }
    .onChange(of: tab) {
      if tab == .files, model.diff.problem != nil { Task { await model.loadDiff(app) } }
    }
  }

  private func top(_ detail: GithubPullDetail) -> some View {
    VStack(alignment: .leading, spacing: DesktopPage.gap) {
      PullCrumbs(repository: repository, number: number)

      PullHeading(pull: detail.pull, part: PullStackPart(detail)) {
        PullStatusPopover(repository: repository, detail: detail, busy: changing) { action in
          if action == .close { closing = true } else { Task { await change(action) } }
        } merged: { outcome in
          mergeNote = outcome.note
          await model.loadPull(app)
        }
        .pullCloseConfirmation(number, isPresented: $closing) { Task { await change(.close) } }
      } actions: {
        PullActions(pull: detail.pull, detail: detail) {
          await refresh()
        } reviewed: {
          await model.loadPull(app)
        }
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
    .boardCard(flush: expanded)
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

  private func choice(_ tab: Tab) -> UnderlineTabs<Tab>.Choice {
    let count =
      switch tab {
      case .conversation: model.pull.value?.comments.count
      case .files: model.files?.count
      case .checks: model.pull.value?.checks.count
      }

    return .init(value: tab, title: tab.rawValue, symbol: tab.symbol, count: count)
  }

  private var detail: GithubPullDetail? { model.pull.value }

  private func refresh() async {
    await model.refresh(app, withDiff: tab == .files)
  }

  private func change(_ action: GithubPullStatusAction) async {
    changing = true

    defer { changing = false }

    if await app.changePull(repository, number, action) { await model.loadPull(app) }
  }
}
