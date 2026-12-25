import AppKit
import SwiftUI
import VisorKit

private enum GithubShown: Hashable {
  case list(GithubList.Tab)
  case deploy
}

extension GithubList {
  fileprivate static let leftOn = "githubPage"

  fileprivate convenience init(remembered: UserDefaults) {
    self.init()
    tab = Tab(rawValue: remembered.string(forKey: Self.leftOn) ?? "") ?? tab
  }

  fileprivate func recentlyMerged(_ queries: QueryStore) -> [GithubPull] {
    tab == .mine && filter.isEmpty && !narrowing.narrows ? Array((merged(queries)?.authored ?? []).prefix(10)) : []
  }
}

struct GithubView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.windowVisibility) private var window
  @Environment(\.desktopLayout) private var desktopLayout
  @State private var list = GithubList(remembered: .standard)
  @State private var expandedStacks: [String: Bool] = [:]
  @State private var deploys = false
  @AppStorage(GithubList.leftOn) private var remembered = ""
  @State private var deploying = false
  @State private var desk = DeployDesk()
  @State private var picked: GithubItem?
  @State private var narrow = false

  private var shown: Binding<GithubShown> {
    Binding {
      deploying ? .deploy : .list(list.tab)
    } set: {
      switch $0 {
      case .deploy: deploying = true
      case .list(let tab):
        deploying = false
        list.tab = tab
      }

      remembered = deploying ? "deploy" : list.tab.rawValue
    }
  }

  var body: some View {
    rows
      .pageTitle("GitHub", subtitle: subtitle)
      .onAppear { offersDeploys(app.queries[DeployService.available].value == true) }
      .task(id: list.historyKey) { await list.watch(app.queries, in: window) }
      .task { offersDeploys((try? await app.queries.fetch(DeployService.available)) ?? false) }
      .task(id: deploying) { if deploying { await desk.watch(app.queries, in: window) } }
      .onChange(of: list.tab) { list.tabChanged() }
  }

  private func offersDeploys(_ offered: Bool) {
    deploys = offered
    deploying = offered && remembered == "deploy"
  }

  private func refresh() async {
    await list.refresh(app.queries)
  }

  private var subtitle: String {
    if deploying {
      return desk.options(app.queries).value.map { "Release tags from \($0.repo)" }
        ?? "Release tags to your environments"
    }

    guard list.loaded(app.queries) else { return "Pull requests and runs" }

    if list.tab == .actions {
      let count = list.narrowedRuns(app.queries).shown.count

      return count == 1 ? "1 run" : "\(count) runs"
    }

    let count = list.narrowedPulls(app.queries).shown.count
    let open = list.tab == .review ? "waiting on your review" : list.tab == .mine ? "of yours open" : "open"

    return count == 1 ? "1 pull request \(open)" : "\(count) pull requests \(open)"
  }

  private var rows: some View {
    List(selection: $picked) {
      Section {
        GithubTop(list: list, shown: shown, deploys: deploys)
      }

      if deploying {
        Section { DeployPage(desk: desk).cardPageRow() }
      } else {
        if !list.chosenHistory.isEmpty { historyNote.cardPageRow() }

        groups
        status
      }
    }
    .githubColumn(width: desktopLayout.page, narrow: $narrow)
    .ringRefreshable { if !deploying { await refresh() } }
    .focusSection()
    .onKeyPress(.return) {
      guard let picked, !(NSApp.keyWindow?.firstResponder is NSText) else { return .ignored }

      open(picked)

      return .handled
    }
    .onChange(of: list.tab) { picked = nil }
  }

  private func open(_ item: GithubItem) {
    switch item {
    case .pull(let repository, let number): app.path.append(.pull(repository, number))
    case .run(let repository, let id): app.path.append(.run(repository, id))
    case .stack(let id, let attention):
      DeskMotion.panel { expandedStacks[id] = !(expandedStacks[id] ?? attention) }
    }
  }

  @ViewBuilder
  private var groups: some View {
    if list.loading(app.queries) {
      GithubRowsGhost(list: list, narrow: narrow)
    } else if list.tab == .actions {
      RunGroups(groups: list.runsByRepository(app.queries), picked: $picked, open: open)
    } else {
      PullGroups(
        pulls: list.narrowedPulls(app.queries).shown, merged: list.recentlyMerged(app.queries), narrow: narrow,
        picked: $picked, expandedStacks: $expandedStacks, open: open, refresh: refresh)
    }
  }

  @ViewBuilder
  private var historyNote: some View {
    if !list.chosenHistory.isEmpty {
      let names = list.chosenHistory.map(\.rawValue).joined(separator: " and ")

      Text(
        list.historyProblem(app.queries).map { "Can't read \(names) pull requests: \($0)" }
          ?? "The most recently updated \(names) pull requests."
      )
      .font(.system(size: 12))
      .foregroundStyle(list.historyProblem(app.queries) == nil ? Palette.dim : Palette.red)
    }
  }

  @ViewBuilder
  private var status: some View {
    if !list.loaded(app.queries) {
      Group {
        if list.tab == .actions {
          ResourceStatus(resource: list.runsRead(app.queries), failure: "Can't read GitHub", ghosted: true)
        } else if list.tab == .all {
          ResourceStatus(resource: list.overviewRead(app.queries), failure: "Can't read GitHub", ghosted: true)
        } else {
          ResourceStatus(resource: list.overviewRead(app.queries), failure: "Can't read GitHub", ghosted: true)
        }
      }
      .cardPageRow()
    } else if list.empty(app.queries) {
      ContentUnavailableView(
        list.narrowed ? "Nothing matches" : "Nothing here",
        systemImage: list.tab == .actions ? "play.circle" : "arrow.triangle.pull",
        description: Text(list.emptyNote)
      )
      .padding(.vertical, Space.xxxl)
      .cardPageRow()
    }
  }
}

private struct GithubTop: View {
  @Environment(AppModel.self) private var app
  @Bindable var list: GithubList
  @Binding var shown: GithubShown
  let deploys: Bool

  private var deploying: Bool { shown == .deploy }

  var body: some View {
    VStack(spacing: DesktopPage.gap) {
      header
      pageControls
    }
    .placeHeaderRow()
  }

  private var choices: [(value: GithubShown, title: String)] {
    GithubList.Tab.allCases.map { (GithubShown.list($0), $0.title) } + (deploys ? [(.deploy, "Deploy")] : [])
  }

  private func count(_ shown: GithubShown) -> Int? {
    switch shown {
    case .list(.mine): list.pulls(app.queries)?.authored.count
    case .list(.review): list.pulls(app.queries)?.reviewing.count
    case .list(.all): list.every(app.queries)?.count
    case .list(.actions), .deploy: nil
    }
  }

  private var header: some View {
    PlaceHeader(mark: Image("Brand-Github"), title: "GitHub") {
      if let login = list.pulls(app.queries)?.login {
        Text("@\(login)").font(.system(size: 14)).foregroundStyle(Palette.muted)
      }
    } actions: {
      if !deploying {
        PageSearch(prompt: prompt, text: $list.filter)
        RefreshButton { await list.refresh(app.queries) }
      }
    }
  }

  // oxlint-disable-next-line visor/comments -- NSTableView widens its column to its widest row
  /// The controls ride in the list as a row, and a row wider than the list widens the list's whole table, drawing every
  /// row past both edges of the pane, so when they don't fit on one line the tabs scroll and the filters wrap.
  private var pageControls: some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: Space.md) {
        segments
        filters
      }

      VStack(alignment: .leading, spacing: Space.sm) {
        ViewThatFits(in: .horizontal) {
          segments
          DeskSegments(label: "List", selection: $shown, choices: choices, tabs: true)
          ScrollView(.horizontal) { segments }.scrollIndicators(.hidden)
        }

        filters.padding(.leading, -Space.md)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  private var segments: some View {
    DeskSegments(label: "List", selection: $shown, choices: choices, tabs: true, count: count)
  }

  @ViewBuilder
  private var filters: some View {
    if !deploying, list.tab != .review { list.filterMenu(app.queries) }
  }

  private var prompt: String { list.tab == .actions ? "Filter runs" : "Filter pull requests" }
}

private struct PullGroups: View {
  let pulls: [GithubPull]
  let merged: [GithubPull]
  let narrow: Bool
  var ghost = false
  @Binding var picked: GithubItem?
  @Binding var expandedStacks: [String: Bool]
  let open: (GithubItem) -> Void
  let refresh: () async -> Void

  var body: some View {
    let groups = GithubPulls.byRepository(pulls)

    ForEach(groups, id: \.repository) { group in
      let entries = GithubPulls.entries(group.pulls)

      Section {
        RepositoryHeading(name: group.repository, note: "\(group.pulls.count)")
          .ghosted(
            ghost ? 0 : nil, label: group.repository == groups.first?.repository ? "Loading pull requests" : nil
          )
          .cardHeading()

        ForEach(Array(entries.enumerated()), id: \.element.id) { index, entry in
          let isLast = index == entries.count - 1

          switch entry {
          case .pull(let pull): pullLine(pull, wave: index + 1, last: isLast)
          case .stack(let stack): stackLines(stack, wave: index + 1, last: isLast)
          }
        }
      }
    }

    if !merged.isEmpty {
      Section {
        RepositoryHeading(name: "Recently merged", note: "\(merged.count) latest", mono: false)
          .ghosted(ghost ? 0 : nil)
          .cardHeading()

        ForEach(Array(merged.enumerated()), id: \.element.id) { index, pull in
          pullLine(pull, wave: index + 1, last: index == merged.count - 1)
        }
      }
    }
  }

  private func pullLine(_ pull: GithubPull, wave: Int, step: StackPart? = nil, last: Bool = false) -> some View {
    let item = GithubItem.pull(pull.repository, pull.number)

    return PullLine(pull: pull, step: step, narrow: narrow, open: { open(item) }, changed: refresh)
      .ghosted(ghost ? wave : nil)
      .githubRow(item, picked: $picked, hairline: step == nil, last: last) { open(item) }
  }

  private func stackNote(_ stack: PullStackGroup) -> String {
    let count = stack.pulls.count == stack.size ? "\(stack.size)" : "\(stack.pulls.count) of \(stack.size)"
    let base = stack.pulls.last?.stack?.position == 1 ? stack.pulls.last.map { " onto \($0.base)" } ?? "" : ""

    return "\(count) pull requests\(base)"
  }

  @ViewBuilder
  private func stackLines(_ stack: PullStackGroup, wave: Int, last isLastEntry: Bool) -> some View {
    let expanded = expandedStacks[stack.id] ?? stack.attention
    let item = GithubItem.stack(stack.id, attention: stack.attention)

    HStack(spacing: Space.xs) {
      Image(systemName: "chevron.right").font(.system(size: 12, weight: .medium)).foregroundStyle(Palette.muted)
        .rotationEffect(.degrees(expanded ? 90 : 0))
        .frame(width: 14)
      Image(systemName: "square.3.layers.3d").font(.system(size: 14)).foregroundStyle(Palette.muted).frame(width: 15)
      Text("Stack \(stack.number.issueReference)").font(.system(size: 16)).foregroundStyle(Palette.muted)
      CountBubble(note: stack.pulls.count == stack.size ? "\(stack.size)" : "\(stack.pulls.count) of \(stack.size)")
        .help(stackNote(stack))
      Spacer(minLength: 0)
      CheckGlyph(state: stack.pulls.contains { $0.checks == .failed } ? .failed : stack.checks, size: 15)
    }
    .ghosted(ghost ? wave : nil)
    .githubRow(item, picked: $picked, last: isLastEntry && !expanded) { open(item) }
    .accessibilityValue(expanded ? "Expanded" : "Collapsed")
    .itemActions {
      Button(expanded ? "Collapse" : "Expand", systemImage: expanded ? "chevron.up" : "chevron.down") { open(item) }
    }

    if expanded {
      let base = stack.pulls.last?.stack?.position == 1 ? stack.pulls.last?.base : nil

      ForEach(Array(stack.pulls.enumerated()), id: \.element.id) { index, pull in
        let lastInStack = index == stack.pulls.count - 1 && base == nil

        pullLine(
          pull, wave: wave + index + 1,
          step: StackPart(number: pull.stack?.position ?? index + 1, first: index == 0, last: lastInStack),
          last: isLastEntry && lastInStack)
      }

      if let base {
        HStack(spacing: Space.sm) {
          StackNode(first: false, last: true) { GitBranchGlyph(size: 12) }
          BranchChip(name: base)
        }
        .ghosted(ghost ? wave + stack.pulls.count + 1 : nil)
        .frame(maxWidth: .infinity, minHeight: 32, alignment: .leading)
        .githubRowInsets(hairline: false, last: isLastEntry, vertical: Space.xxs)
        .selectionDisabled()
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Based on \(base)")
      }
    }
  }
}

private struct RunGroups: View {
  let groups: [(repository: String, runs: [GithubRun])]
  var ghost = false
  @Binding var picked: GithubItem?
  let open: (GithubItem) -> Void

  var body: some View {
    ForEach(groups, id: \.repository) { group in
      Section {
        RepositoryHeading(name: group.repository, note: "\(group.runs.count)")
          .ghosted(ghost ? 0 : nil, label: group.repository == groups.first?.repository ? "Loading runs" : nil)
          .cardHeading()

        ForEach(Array(group.runs.enumerated()), id: \.element.id) { index, run in
          let item = GithubItem.run(run.repository, run.id)

          RunLine(run: run)
            .ghosted(ghost ? index + 1 : nil)
            .githubRow(item, picked: $picked, last: index == group.runs.count - 1) { open(item) }
            .itemActions {
              Button("Open", systemImage: "play.circle") { open(item) }

              if let link = URL(string: run.url) {
                Divider()
                Link(destination: link) { Label("Open in GitHub", systemImage: "arrow.up.right.square") }
                Button("Copy link", systemImage: "link") { Clipboard.copy(link) }
              }
            } preview: {
              RunLine(run: run)
            }
        }
      }
    }
  }
}

struct GithubGhost: View {
  @Environment(AppModel.self) private var app
  @Environment(\.desktopLayout) private var desktopLayout
  @AppStorage(GithubList.leftOn) private var remembered = ""
  @State private var list = GithubList(remembered: .standard)
  @State private var narrow = false

  var body: some View {
    let deploys = app.queries[DeployService.available].value == true
    let deploying = deploys && remembered == "deploy"

    List {
      Section {
        GithubTop(list: list, shown: .constant(deploying ? .deploy : .list(list.tab)), deploys: deploys)
          .allowsHitTesting(false)
      }

      if deploying {
        Section { DeployGhost().cardPageRow() }
      } else {
        GithubRowsGhost(list: list, narrow: narrow)
      }
    }
    .githubColumn(width: desktopLayout.page, narrow: $narrow)
  }
}

private struct GithubRowsGhost: View {
  @Environment(AppModel.self) private var app
  let list: GithubList
  let narrow: Bool

  var body: some View {
    let known = list.loaded(app.queries)

    if list.tab == .actions {
      RunGroups(
        groups: known ? list.runsByRepository(app.queries) : [("visor/app", GhostSamples.runs)], ghost: true,
        picked: .constant(nil), open: { _ in })
    } else {
      PullGroups(
        pulls: known ? list.narrowedPulls(app.queries).shown : GhostSamples.pulls,
        merged: known ? list.recentlyMerged(app.queries) : [], narrow: narrow, ghost: true, picked: .constant(nil),
        expandedStacks: .constant([:]), open: { _ in }, refresh: {})
    }
  }
}

extension GithubList.Tab {
  fileprivate var title: String {
    switch self {
    case .mine: "Your PRs"
    case .review: "Review requests"
    case .all: "All PRs"
    case .actions: "Actions"
    }
  }
}

private enum GithubItem: Hashable {
  case pull(String, Int)
  case run(String, Int)
  case stack(String, attention: Bool)
}

private struct RepositoryHeading: View {
  let name: String
  let note: String
  var mono = true

  var body: some View {
    HStack(spacing: Space.xs) {
      Image(systemName: mono ? "book.closed" : "arrow.triangle.merge").font(.system(size: 13))
        .foregroundStyle(Palette.muted)
      Text(name).font(mono ? .mono(14) : .system(size: 14, weight: .semibold))
        .foregroundStyle(Palette.text)
        .accessibilityAddTraits(.isHeader)
      CountBubble(note: note)
    }
    .contextMenu {
      if mono, let link = URL(string: "https://github.com/\(name)") {
        Link(destination: link) { Label("Open on GitHub", systemImage: "arrow.up.right.square") }
        Button("Copy link", systemImage: "link") { Clipboard.copy(link) }
      }
    }
  }
}

extension View {
  @ViewBuilder
  fileprivate func ghosted(_ wave: Int?, label: String? = nil) -> some View {
    if let wave { ghost(wave, label: label) } else { self }
  }

  fileprivate func githubColumn(width: CGFloat, narrow: Binding<Bool>) -> some View {
    cardList()
      .onGeometryChange(for: Bool.self) {
        $0.size.width < 740
      } action: {
        narrow.wrappedValue = $0
      }
      .pageListColumn(width: width, side: Space.lg)
      .contentMargins(.bottom, DesktopPage.bottom, for: .scrollContent)
  }

  fileprivate func githubRow(
    _ item: GithubItem, picked: Binding<GithubItem?>, hairline: Bool = true, last: Bool = false,
    open: @escaping () -> Void
  )
    -> some View
  {
    githubRowInsets(chosen: picked.wrappedValue == item, hairline: hairline, last: last)
      .contentShape(.rect)
      .onTapGesture {
        picked.wrappedValue = item
        open()
      }
      .accessibilityAddTraits(.isButton)
      .accessibilityAction(.default, open)
      .tag(item)
  }

  fileprivate func githubRowInsets(
    chosen: Bool = false, hairline: Bool = true, last: Bool = false, vertical: CGFloat = Space.sm
  )
    -> some View
  {
    cardRowSurface().padding(.vertical, vertical - Space.sm).pageCardRow(chosen: chosen, hairline: hairline, last: last)
  }
}

private struct PullLine: View {
  @Environment(AppModel.self) private var app
  let pull: GithubPull
  var step: StackPart?
  let narrow: Bool
  let open: () -> Void
  let changed: () async -> Void
  @State private var closing = false

  private var offered: [GithubPullStatusAction] {
    GithubPullStatusAction.offered(state: pull.state, draft: pull.draft, editable: pull.editable == true)
  }

  var body: some View {
    face
      .itemActions {
        Button("Open", systemImage: "arrow.triangle.pull", action: open)

        ForEach(offered) { action in
          Button(
            PullStatusMenu.label(action), systemImage: PullStatusMenu.symbol(action),
            role: action == .close ? .destructive : nil
          ) {
            if action == .close { closing = true } else { change(action) }
          }
        }

        if let link = URL(string: pull.url) {
          Divider()
          Link(destination: link) { Label("Open in GitHub", systemImage: "arrow.up.right.square") }
          Button("Copy link", systemImage: "link") { Clipboard.copy(link) }
        }
      } preview: {
        PullPreview(pull: pull)
      }
      .pullCloseConfirmation(pull.number, isPresented: $closing) { change(.close) }
  }

  private var face: some View {
    HStack(spacing: Space.sm) {
      if let step {
        StackNode(first: step.first, last: step.last) { Text("\(step.number)").font(.mono(10)) }
          .accessibilityLabel("Part \(step.number) of \(pull.stack?.size ?? step.number)")
      }

      BranchMark(pull: pull)

      VStack(alignment: .leading, spacing: 5) {
        Text(pull.title).font(.system(size: 16, weight: .medium)).foregroundStyle(Palette.text)
          .lineLimit(narrow ? 2 : 1)

        WrappingRow(spacing: Space.sm, lineSpacing: Space.xxs) {
          Text(pull.number.issueReference)
          Text(pull.author)
          Text(pull.branch).font(.mono(12))
          Text("updated \(pull.updated.ago)")
        }
        .font(.system(size: 12))
        .foregroundStyle(Palette.dim)
        .lineLimit(1)

        if narrow || !pull.labels.isEmpty {
          WrappingRow(spacing: Space.xs, centered: true) {
            if narrow { marks }

            ForEach(pull.labels, id: \.name) { LabelChip(label: $0) }
          }
          .padding(.top, Space.xxs)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)

      if !narrow { marks }
    }
  }

  @ViewBuilder private var marks: some View {
    if pull.linked == true {
      Image(systemName: "link").font(.system(size: 12)).foregroundStyle(Palette.accent)
        .accessibilityLabel("Linked to a chat")
    }

    if pull.conflicts { StageChip(label: "Conflicts", stage: "stopped") }

    if let review = pull.review.badge { StageChip(label: review.label, stage: review.stage) }

    CheckGlyph(state: pull.checks)
  }

  private func change(_ action: GithubPullStatusAction) {
    Task {
      if await app.changePull(pull.repository, pull.number, action) { await changed() }
    }
  }
}

private struct RunLine: View {
  let run: GithubRun

  var body: some View {
    HStack(spacing: Space.sm) {
      CheckGlyph(state: run.state, size: 18)

      VStack(alignment: .leading, spacing: 5) {
        Text(run.heading).font(.system(size: 16, weight: .medium)).foregroundStyle(Palette.text).lineLimit(1)
          .frame(minHeight: 24)

        HStack(spacing: Space.sm) {
          Text(run.workflow)
          Text(run.branch).font(.mono(12)).truncationMode(.tail).layoutPriority(-1)
          Text(run.trigger)
          Text(run.created.ago)
        }
        .font(.system(size: 12))
        .foregroundStyle(Palette.dim)
        .lineLimit(1)
        .frame(minHeight: 18)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }
}

private struct StackPart {
  let number: Int
  let first: Bool
  let last: Bool
}
