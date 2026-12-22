import SwiftUI
import VisorKit

struct GithubView: View {
  @Environment(AppModel.self) private var app
  @State private var list = GithubList()
  @State private var expandedStacks: [String: Bool] = [:]

  var body: some View {
    CardList {
      if list.loading(app.queries) {
        RepositoryCard(name: "visor/app", count: 5, inset: list.tab == .actions ? 47 : 48, ghost: true) {
          if list.tab == .actions {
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

      if list.tab == .actions {
        ForEach(list.runsByRepository(app.queries), id: \.repository) { group in
          RepositoryCard(name: group.repository, count: group.runs.count, inset: 47) {
            ForEach(group.runs) { ActionsRunRow(run: $0) }
          }
        }
      } else {
        ForEach(GithubPulls.byRepository(list.narrowedPulls(app.queries).shown), id: \.repository) { group in
          RepositoryCard(name: group.repository, count: group.pulls.count, inset: 48) {
            ForEach(GithubPulls.entries(group.pulls)) { entry in
              switch entry {
              case .pull(let pull): PullLink(pull: pull) { await list.refresh(app.queries) }
              case .stack(let stack): stackRows(stack)
              }
            }
          }
        }
      }
    }
    .pageTitle("GitHub")
    .pinnedBar(.top) {
      Picker("List", selection: $list.tab) {
        ForEach(GithubList.Tab.allCases, id: \.self) { tab in Text(list.label(tab, app.queries)).tag(tab) }
      }
      .segmentedTabs(list.tab)
      .accessibilityIdentifier("github-tabs")
    }
    .barItems { ToolbarItem(placement: .topBarTrailing) { list.filterMenu(app.queries) } }
    .searchInBar(list.tab == .actions ? "Filter runs" : "Filter pull requests", text: $list.filter)
    .overlay { overlay }
    .ringRefreshable { await list.refresh(app.queries) }
    .task(id: list.historyKey) { await list.watch(app.queries) }
    .onChange(of: list.tab) { list.tabChanged() }
  }

  @ViewBuilder
  private var historyNote: some View {
    if !list.chosenHistory.isEmpty {
      let names = list.chosenHistory.map(\.rawValue).joined(separator: " and ")

      Text(
        list.historyProblem(app.queries).map { "Can't read \(names) pull requests: \($0)" }
          ?? "The most recently updated \(names) pull requests."
      )
      .font(.footnote)
      .foregroundStyle(list.historyProblem(app.queries) == nil ? Palette.dim : Palette.red)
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
        PullLink(pull: pull, step: pull.stack?.position) { await list.refresh(app.queries) }
      }

      if stack.pulls.last?.stack?.position == 1, let base = stack.pulls.last?.base {
        HStack(spacing: 8) {
          StackStep { Image(systemName: "arrow.triangle.branch").font(.system(size: 10, weight: .semibold)) }
          Text(base).font(.mono(12)).foregroundStyle(Palette.muted)
            .padding(.horizontal, 6).padding(.vertical, 2)
            .background(Palette.panelLight, in: .rect(cornerRadius: 4))
        }
        .padding(.leading, 12)
        .cardRowSurface()
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Based on \(base)")
      }
    }
  }

  @ViewBuilder
  private var overlay: some View {
    if !list.loaded(app.queries) {
      if list.tab == .actions {
        ResourceStatus(resource: list.runsRead(app.queries), failure: "Can't read GitHub", ghosted: true)
      } else if list.tab == .all {
        ResourceStatus(resource: list.overviewRead(app.queries), failure: "Can't read GitHub", ghosted: true)
      } else {
        ResourceStatus(resource: list.overviewRead(app.queries), failure: "Can't read GitHub", ghosted: true)
      }
    } else if list.empty(app.queries) {
      ContentUnavailableView(
        list.narrowed ? "Nothing matches" : "Nothing here",
        systemImage: list.tab == .actions ? "play.circle" : "arrow.triangle.pull",
        description: Text(list.emptyNote))
    }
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
    .pointerMenu {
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
        Link(destination: link) { Label("Open in GitHub", mark: .github) }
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
        RowChevron().rotationEffect(.degrees(expanded ? 90 : 0))
      }
      .font(.subheadline.weight(.medium))
    }
    .buttonStyle(CardRowStyle())
    .accessibilityValue(expanded ? "Expanded" : "Collapsed")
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
    }
    .buttonStyle(CardRowStyle())
  }
}
