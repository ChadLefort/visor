import SwiftUI
import VisorKit

struct GithubView: View {
  @Environment(AppModel.self) private var app
  @State private var tab = Tab.mine
  @State private var pullsRead = Resource<GithubPulls>()
  @State private var everyRead = Resource<[GithubPull]>()
  @State private var runsRead = Resource<[GithubRun]>()
  @State private var historyRead = [PullState.merged: Resource<GithubPulls>(), .closed: Resource<GithubPulls>()]
  @State private var everyHistoryRead = [PullState.merged: Resource<[GithubPull]>(), .closed: Resource<[GithubPull]>()]
  @State private var filter = ""
  @State private var narrowing = GithubListFilter()
  @State private var expandedStacks: [String: Bool] = [:]

  enum Tab: String, CaseIterable {
    case mine = "Your PRs"
    case review = "Reviews"
    case all = "All"
    case actions = "Actions"
  }

  var body: some View {
    CardList {
      if tab == .actions ? runsRead.loading : tab == .all ? everyRead.loading : pullsRead.loading {
        RepositoryCard(name: "visor/app", count: 5, inset: tab == .actions ? 47 : 48, ghost: true) {
          if tab == .actions {
            ForEach(Array(GhostSamples.runs.enumerated()), id: \.offset) { index, run in
              ActionsRunRow(run: run).ghostRow(index, label: "Loading runs")
            }
          } else {
            ForEach(Array(GhostSamples.pulls.enumerated()), id: \.offset) { index, pull in
              PullRow(pull: pull).ghostRow(index, label: "Loading pull requests").cardRowSurface()
            }
          }
        }
      }

      historyNote

      if tab == .actions {
        ForEach(byRepository(narrowedRuns.shown), id: \.repository) { group in
          RepositoryCard(name: group.repository, count: group.runs.count, inset: 47) {
            ForEach(group.runs) { ActionsRunRow(run: $0) }
          }
        }
      } else {
        ForEach(GithubPulls.byRepository(narrowedPulls.shown), id: \.repository) { group in
          RepositoryCard(name: group.repository, count: group.pulls.count, inset: 48) {
            ForEach(GithubPulls.entries(group.pulls)) { entry in
              switch entry {
              case .pull(let pull): PullLink(pull: pull) { await load() }
              case .stack(let stack): stackRows(stack)
              }
            }
          }
        }
      }
    }
    .pageTitle("GitHub")
    .pinnedBar(.top) {
      Picker("List", selection: $tab) {
        ForEach(Tab.allCases, id: \.self) { tab in Text(label(tab)).tag(tab) }
      }
      .pickerStyle(.segmented)
      .accessibilityIdentifier("github-tabs")
    }
    .toolbar { ToolbarItem(placement: .topBarTrailing) { filterMenu } }
    .searchInBar(tab == .actions ? "Filter runs" : "Filter pull requests", text: $filter)
    .overlay { overlay }
    .refreshable { await load() }
    .task { await load() }
    .task(id: tab) { if tab == .actions, runs == nil { await loadRuns() } }
    .task(id: "\(tab.rawValue) \(chosenHistory.map(\.rawValue))") { await loadHistory(onlyUnread: true) }
    .onChange(of: tab) {
      let kept = Set(GithubFilters.history.map(\.id))

      narrowing.show = ownerView ? narrowing.show.intersection(kept) : []
      narrowing.labels = []
      narrowing.workflows = []
    }
  }

  private func label(_ tab: Tab) -> String {
    switch tab {
    case .mine: pulls.map { "\(tab.rawValue) \($0.authored.count)" } ?? tab.rawValue
    case .review: pulls.map { "\(tab.rawValue) \($0.reviewing.count)" } ?? tab.rawValue
    case .all: every.map { "\(tab.rawValue) \($0.count)" } ?? tab.rawValue
    case .actions: tab.rawValue
    }
  }

  private var ownerView: Bool { tab == .mine || tab == .all }

  private var chosenHistory: [PullState] { ownerView ? narrowing.history : [] }

  private func historyLoaded(_ state: PullState) -> Bool {
    tab == .all ? everyHistoryRead[state]?.value != nil : historyRead[state]?.value != nil
  }

  private var historyProblem: String? {
    chosenHistory.lazy.compactMap { tab == .all ? everyHistoryRead[$0]?.problem : historyRead[$0]?.problem }.first
  }

  private var source: [GithubPull] {
    switch tab {
    case .review: pulls?.reviewing ?? []
    case .all: ((every ?? []) + chosenHistory.flatMap { everyHistoryRead[$0]?.value ?? [] }).unique
    default: ((pulls?.authored ?? []) + chosenHistory.flatMap { historyRead[$0]?.value?.authored ?? [] }).unique
    }
  }

  private var narrowedPulls: GithubListFilter.Narrowed<GithubPull> {
    let typed = filter.trimmingCharacters(in: .whitespaces)
    let matching =
      typed.isEmpty
      ? source
      : source.filter { pull in
        ([pull.title, pull.repository, pull.branch, pull.number.issueReference] + pull.labels.map(\.name))
          .contains { $0.localizedStandardContains(typed) }
      }

    return narrowing.narrow(
      matching, by: tab == .review ? GithubFilters.review : GithubFilters.authored + GithubFilters.history,
      repository: \.repository, labels: { $0.labels.map(\.name) })
  }

  private var narrowedRuns: GithubListFilter.Narrowed<GithubRun> {
    let typed = filter.trimmingCharacters(in: .whitespaces)
    let matching = (runs ?? []).filter { run in
      typed.isEmpty
        || [run.title, run.workflow, run.repository, run.branch].contains { $0.localizedStandardContains(typed) }
    }

    return narrowing.narrow(matching, by: GithubFilters.runs, repository: \.repository, workflow: { $0.workflow })
  }

  private var filterMenu: some View {
    if tab == .actions {
      let narrowed = narrowedRuns

      return GithubFilterMenu(
        filter: $narrowing,
        choices: GithubFilters.runs.map {
          GithubFilterMenu.Choice(id: $0.id, label: $0.label, count: narrowed.counts[$0.id])
        },
        repositories: narrowed.repositories, labels: [], workflows: narrowed.workflows)
    }

    let narrowed = narrowedPulls
    let filters = tab == .review ? GithubFilters.review : GithubFilters.authored + GithubFilters.history

    return GithubFilterMenu(
      filter: $narrowing,
      choices: filters.map { filter in
        let unread = PullState(rawValue: filter.id).map { !chosenHistory.contains($0) || !historyLoaded($0) } ?? false

        return GithubFilterMenu.Choice(
          id: filter.id, label: filter.label, count: unread ? nil : narrowed.counts[filter.id])
      },
      repositories: narrowed.repositories, labels: narrowed.labels, workflows: [])
  }

  @ViewBuilder
  private var historyNote: some View {
    if !chosenHistory.isEmpty {
      let names = chosenHistory.map(\.rawValue).joined(separator: " and ")

      Text(
        historyProblem.map { "Can't read \(names) pull requests: \($0)" }
          ?? "The most recently updated \(names) pull requests."
      )
      .font(.footnote)
      .foregroundStyle(historyProblem == nil ? Palette.dim : Palette.red)
      .padding(.horizontal, 16)
      .padding(.top, 16)
    }
  }

  @ViewBuilder
  private func stackRows(_ stack: PullStackGroup) -> some View {
    let expanded = expandedStacks[stack.id] ?? stack.attention

    StackHeaderRow(stack: stack, expanded: expanded) {
      withAnimation(.snappy) { expandedStacks[stack.id] = !expanded }
    }

    if expanded {
      ForEach(stack.pulls) { pull in
        PullLink(pull: pull, step: pull.stack?.position) { await load() }
      }

      if stack.pulls.last?.stack?.position == 1, let base = stack.pulls.last?.base {
        HStack(spacing: 8) {
          StackStep { Image(systemName: "arrow.triangle.branch").font(.system(size: 10, weight: .semibold)) }
          Text(base).font(.mono(12)).foregroundStyle(Palette.muted)
            .padding(.horizontal, 6).padding(.vertical, 2)
            .background(Palette.panelLight, in: .rect(cornerRadius: 4))
        }
        .padding(.leading, 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .cardRowSurface()
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Based on \(base)")
      }
    }
  }

  private func byRepository(_ runs: [GithubRun]) -> [(repository: String, runs: [GithubRun])] {
    var order: [String] = []
    var groups: [String: [GithubRun]] = [:]

    for run in runs.sorted(by: { $0.created > $1.created }) {
      if groups[run.repository] == nil { order.append(run.repository) }

      groups[run.repository, default: []].append(run)
    }

    return order.map { ($0, groups[$0] ?? []) }
  }

  private var pulls: GithubPulls? { pullsRead.value }

  private var every: [GithubPull]? { everyRead.value }
  private var runs: [GithubRun]? { runsRead.value }

  @ViewBuilder
  private var overlay: some View {
    let loaded =
      tab == .actions
      ? runs != nil : (tab == .all ? every != nil : pulls != nil) && chosenHistory.allSatisfy(historyLoaded)
    let empty = tab == .actions ? narrowedRuns.shown.isEmpty : narrowedPulls.shown.isEmpty
    let narrowed = !filter.isEmpty || narrowing.narrows

    if !loaded {
      if tab == .actions {
        ResourceStatus(resource: runsRead, failure: "Can't read GitHub", ghosted: true)
      } else if tab == .all {
        ResourceStatus(resource: everyRead, failure: "Can't read GitHub", ghosted: true)
      } else {
        ResourceStatus(resource: pullsRead, failure: "Can't read GitHub", ghosted: true)
      }
    } else if empty {
      ContentUnavailableView(
        narrowed ? "Nothing matches" : "Nothing here",
        systemImage: tab == .actions ? "play.circle" : "arrow.triangle.pull",
        description: Text(
          !filter.isEmpty
            ? "Nothing matches “\(filter)”."
            : narrowing.narrows
              ? "Nothing matches these filters."
              : tab == .actions
                ? "No runs you triggered in the repositories of your open pull requests."
                : "Nothing open here right now."
        ))
    }
  }

  private func load() async {
    async let own: Void = pullsRead.load(app.client) { try await $0.githubPulls() }
    async let every: Void = everyRead.load(app.client) { try await $0.everyGithubPull() }
    async let history: Void = loadHistory(onlyUnread: false)

    _ = await (own, every, history)

    if tab == .actions { await loadRuns() }
  }

  private func loadHistory(onlyUnread: Bool) async {
    for state in chosenHistory {
      if tab == .all, let read = everyHistoryRead[state], !onlyUnread || read.value == nil {
        await read.load(app.client) { try await $0.everyGithubPull(state) }
      } else if tab == .mine, let read = historyRead[state], !onlyUnread || read.value == nil {
        await read.load(app.client) { try await $0.githubPulls(state) }
      }
    }
  }

  private func loadRuns() async {
    await runsRead.load(app.client) { try await $0.githubRuns() }
  }
}

private struct RepositoryCard<Rows: View>: View {
  let name: String
  let count: Int
  let inset: CGFloat
  var ghost = false
  @ViewBuilder let rows: Rows

  var body: some View {
    SwipeCard(inset: inset) {
      Group {
        if ghost {
          RepositoryHeading(name: name, count: count).ghost()
        } else {
          RepositoryHeading(name: name, count: count)
        }
      }
      .padding(.horizontal, 16)
      .padding(.vertical, 11)
      .background(SwipeRowPanel(color: Palette.panelDark))

      rows
    }
  }
}

private struct RepositoryHeading: View {
  let name: String
  let count: Int

  var body: some View {
    HStack(spacing: 8) {
      Image(systemName: "book.closed").foregroundStyle(Palette.muted)
      Text(name).font(.mono(13)).foregroundStyle(Palette.text).lineLimit(1)
      Text("\(count)").font(.caption.monospacedDigit()).foregroundStyle(Palette.dim)
    }
    .font(.subheadline)
    .frame(maxWidth: .infinity, alignment: .leading)
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isHeader)
  }
}

struct PullIcon: View {
  let state: PullState
  let stage: String
  let label: String

  init(pull: GithubPull) {
    state = pull.state
    stage = pull.conflicts ? "stopped" : pull.stage
    label = pull.conflicts ? "\(pull.statusLabel), conflicts with the base branch" : pull.statusLabel
  }

  init(part: GithubStack.Part) {
    state = part.state
    stage = part.stage
    label = part.statusLabel
  }

  var body: some View {
    Image(
      systemName: state == .merged ? "arrow.triangle.merge" : state == .closed ? "xmark.circle" : "arrow.triangle.pull"
    )
    .font(.system(size: 16, weight: .semibold))
    .foregroundStyle(Palette.stage(stage))
    .frame(width: 22)
    .accessibilityLabel(label)
  }
}

private struct PullLink: View {
  @Environment(AppModel.self) private var app
  let pull: GithubPull
  var step: Int?
  let changed: () async -> Void
  @State private var closing = false

  private var offered: [GithubPullStatusAction] {
    GithubPullStatusAction.offered(state: pull.state, draft: pull.draft, editable: pull.editable == true)
  }

  var body: some View {
    NavigationLink(value: Route.pull(pull.repository, pull.number)) {
      HStack(alignment: .top, spacing: 8) {
        if let step {
          StackStep { Text("\(step)").font(.mono(11, weight: .bold)) }
            .accessibilityLabel("Part \(step) of \(pull.stack?.size ?? step)")
        }

        PullRow(pull: pull)
      }
      .padding(.leading, step == nil ? 0 : 12)
    }
    .buttonStyle(CardRowStyle())
    .iconSwipeActions(edge: .leading) {
      ForEach(offered.filter { $0 == .ready || $0 == .draft }) { action in
        Button(PullStatusMenu.shortLabel(action), systemImage: PullStatusMenu.symbol(action)) { change(action) }
          .swipe(action == .ready ? .done : .undo)
      }
    }
    .iconSwipeActions(edge: .trailing, allowsFullSwipe: !offered.contains(.close)) {
      if offered.contains(.close) {
        Button(PullStatusMenu.shortLabel(.close), systemImage: PullStatusMenu.symbol(.close)) { closing = true }
          .swipe(.destroy)
      }

      if let link = URL(string: pull.url) {
        Link(destination: link) { Label("GitHub", mark: .github) }.swipe(.other)
      }
    }
    .pullCloseConfirmation(pull.number, isPresented: $closing) { change(.close) }
  }

  private func change(_ action: GithubPullStatusAction) {
    Task {
      if await app.changePull(pull.repository, pull.number, action) { await changed() }
    }
  }
}

private struct StackHeaderRow: View {
  let stack: PullStackGroup
  let expanded: Bool
  let toggle: () -> Void

  var body: some View {
    Button(action: toggle) {
      HStack(spacing: 8) {
        Image(systemName: "square.stack.3d.up").foregroundStyle(Palette.muted).accessibilityHidden(true)
        Text("Stack \(stack.number.issueReference)").foregroundStyle(Palette.text)
        Text(stack.pulls.count == stack.size ? "\(stack.size)" : "\(stack.pulls.count) of \(stack.size)")
          .font(.caption.monospacedDigit()).foregroundStyle(Palette.dim)
        CheckMark(state: stack.checks, size: 13)
        Spacer(minLength: 0)
        Image(systemName: "chevron.right")
          .font(.footnote.weight(.semibold))
          .foregroundStyle(Palette.dim)
          .rotationEffect(.degrees(expanded ? 90 : 0))
          .accessibilityHidden(true)
      }
      .font(.subheadline.weight(.medium))
    }
    .buttonStyle(CardRowStyle())
    .accessibilityValue(expanded ? "Expanded" : "Collapsed")
  }
}

struct StackStep<Mark: View>: View {
  @ViewBuilder let mark: Mark

  var body: some View {
    mark.foregroundStyle(Palette.muted)
      .frame(width: 20, height: 20)
      .background(Palette.panelLight, in: .circle)
      .padding(.top, 2)
  }
}

struct PullRow: View {
  let pull: GithubPull

  var body: some View {
    HStack(alignment: .top, spacing: 10) {
      PullIcon(pull: pull).padding(.top, 2)

      VStack(alignment: .leading, spacing: 4) {
        Text(pull.title).fontWeight(.medium).foregroundStyle(Palette.text).lineLimit(2)

        let branch = Text(pull.branch).font(.mono(11))

        Text("\(pull.number.issueReference) · \(pull.author) · \(branch)")
          .font(.caption)
          .foregroundStyle(Palette.muted)
          .lineLimit(1)

        HStack(spacing: 8) {
          Text("updated \(pull.updated.ago)")

          if let stack = pull.stack {
            HStack(spacing: 3) {
              Image(systemName: "square.stack.3d.up")
              Text("Stack \(stack.position) of \(stack.size)")
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(stack.position) of \(stack.size) in stack \(stack.number.issueReference)")
          }
        }
        .font(.caption)
        .foregroundStyle(Palette.dim)
        .lineLimit(1)

        if !pull.labels.isEmpty {
          WrappingRow(spacing: 6) { ForEach(pull.labels, id: \.name) { LabelPill(label: $0) } }
        }

        HStack(spacing: 10) {
          if pull.linked == true {
            Image(systemName: "link").foregroundStyle(Palette.accent).accessibilityLabel("Linked to a chat")
          }

          if pull.conflicts { badge("Conflicts", stage: "stopped") }

          if let review = pull.review.badge { badge(review.label, stage: review.stage) }

          CheckMark(state: pull.checks)
        }
        .padding(.top, 2)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding(.vertical, 2)
  }

  private func badge(_ label: String, stage: String) -> some View {
    Text(label).font(.caption.weight(.semibold)).lineLimit(1)
      .padding(.horizontal, 8).padding(.vertical, 3)
      .stageColors(stage)
  }
}

extension GithubRun {
  var heading: String { title.isEmpty ? workflow : title }

  var trigger: String { event.replacingOccurrences(of: "_", with: " ") }
}

struct ActionsRunRow: View {
  let run: GithubRun

  var body: some View {
    NavigationLink(value: Route.run(run.repository, run.id)) {
      HStack(alignment: .top, spacing: 10) {
        CheckMark(state: run.state, size: 16).padding(.top, 2)

        VStack(alignment: .leading, spacing: 4) {
          Text(run.heading).foregroundStyle(Palette.text).lineLimit(2)

          HStack(spacing: 6) {
            Text(run.workflow)
            Text(run.trigger)
            Text(run.created.ago)
          }
          .font(.caption)
          .foregroundStyle(Palette.dim)

          Text(run.branch).font(.mono(11)).foregroundStyle(Palette.dim).lineLimit(1)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
    .buttonStyle(CardRowStyle())
  }
}
