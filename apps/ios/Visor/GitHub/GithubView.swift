import SwiftUI
import VisorKit

/// The owner's pull requests, the ones waiting on their review, and their Actions runs, as the web's
/// GitHub page tabs them, each list by repository.
struct GithubView: View {
  @Environment(AppModel.self) private var app
  @State private var tab = Tab.mine
  @State private var pullsRead = Resource<GithubPulls>()
  @State private var runsRead = Resource<[GithubRun]>()
  @State private var filter = ""

  enum Tab: String, CaseIterable {
    case mine = "Your PRs"
    case review = "Reviews"
    case actions = "Actions"
  }

  var body: some View {
    List {
      ListSwitch {
        Picker("List", selection: $tab) {
          ForEach(Tab.allCases, id: \.self) { tab in Text(label(tab)).tag(tab) }
        }
        .pickerStyle(.segmented)
        .accessibilityIdentifier("github-tabs")
      }

      if tab == .actions ? runsRead.loading : pullsRead.loading {
        Section {
          RepositoryHeading(name: "visor/app", count: 5).ghost()

          Group {
            if tab == .actions {
              ForEach(Array(GhostSamples.runs.enumerated()), id: \.offset) { index, run in
                ActionsRunRow(run: run).ghostRow(index, label: "Loading runs")
              }
            } else {
              ForEach(Array(GhostSamples.pulls.enumerated()), id: \.offset) { index, pull in
                PullRow(pull: pull).ghostRow(index, label: "Loading pull requests")
              }
            }
          }
          .listRowBackground(Palette.panel)
        }
      }

      if tab == .actions {
        ForEach(byRepository(shownRuns), id: \.repository) { group in
          RepositoryCard(name: group.repository, count: group.runs.count) {
            ForEach(group.runs) { ActionsRunRow(run: $0) }
          }
        }
      } else {
        ForEach(GithubPulls.byRepository(shownPulls), id: \.repository) { group in
          RepositoryCard(name: group.repository, count: group.pulls.count) {
            ForEach(GithubPulls.entries(group.pulls)) { entry in
              switch entry {
              case .pull(let pull): PullLink(pull: pull)
              case .stack(let stack): StackRows(stack: stack)
              }
            }
          }
        }
      }
    }
    .listScreen()
    .navigationTitle("GitHub")
    .navigationSubtitle(pulls.map { "@\($0.login)" } ?? "")
    .toolbarTitleDisplayMode(.large)
    .searchable(
      text: $filter, placement: .navigationBarDrawer(displayMode: .always),
      prompt: tab == .actions ? "Filter runs" : "Filter pull requests"
    )
    .paletteButton()
    .overlay { overlay }
    .refreshable { await load() }
    .task { await load() }
    .task(id: tab) { if tab == .actions, runs == nil { await loadRuns() } }
  }

  private func label(_ tab: Tab) -> String {
    switch tab {
    case .mine: pulls.map { "\(tab.rawValue) \($0.authored.count)" } ?? tab.rawValue
    case .review: pulls.map { "\(tab.rawValue) \($0.reviewing.count)" } ?? tab.rawValue
    case .actions: tab.rawValue
    }
  }

  private var shownPulls: [GithubPull] {
    let source = (tab == .review ? pulls?.reviewing : pulls?.authored) ?? []
    let typed = filter.trimmingCharacters(in: .whitespaces)

    return typed.isEmpty
      ? source
      : source.filter { pull in
        ([pull.title, pull.repository, pull.branch, pull.number.issueReference] + pull.labels.map(\.name))
          .contains { $0.localizedStandardContains(typed) }
      }
  }

  private var shownRuns: [GithubRun] {
    let typed = filter.trimmingCharacters(in: .whitespaces)

    return (runs ?? []).filter { run in
      typed.isEmpty
        || [run.title, run.workflow, run.repository, run.branch].contains { $0.localizedStandardContains(typed) }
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
  private var runs: [GithubRun]? { runsRead.value }

  @ViewBuilder
  private var overlay: some View {
    let loaded = tab == .actions ? runs != nil : pulls != nil
    let empty = tab == .actions ? shownRuns.isEmpty : shownPulls.isEmpty

    if !loaded {
      if tab == .actions {
        ResourceStatus(resource: runsRead, failure: "Can't read GitHub", ghosted: true)
      } else {
        ResourceStatus(resource: pullsRead, failure: "Can't read GitHub", ghosted: true)
      }
    } else if empty {
      ContentUnavailableView(
        filter.isEmpty ? "Nothing here" : "Nothing matches",
        systemImage: tab == .actions ? "play.circle" : "arrow.triangle.pull",
        description: Text(
          !filter.isEmpty
            ? "Nothing matches “\(filter)”."
            : tab == .actions
              ? "No runs you triggered in the repositories of your open pull requests." : "Nothing open here right now."
        ))
    }
  }

  private func load() async {
    await pullsRead.load(app.client) { try await $0.githubPulls() }

    if tab == .actions { await loadRuns() }
  }

  private func loadRuns() async {
    await runsRead.load(app.client) { try await $0.githubRuns() }
  }
}

/// A repository's card, as the web's: its name and count heading the card, its rows below.
private struct RepositoryCard<Rows: View>: View {
  let name: String
  let count: Int
  @ViewBuilder let rows: Rows

  var body: some View {
    Section {
      RepositoryHeading(name: name, count: count)
      rows.listRowBackground(Palette.panel)
    }
  }
}

/// A repository's name and count, the first row of its card.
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
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isHeader)
    .listRowBackground(Palette.panelDark)
  }
}

/// A pull request's state as GitHub draws it: open in its review's colour, a draft grey, merged
/// purple, closed or conflicting red.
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

/// A pull request's row, opening its page, with GitHub a swipe away.
private struct PullLink: View {
  let pull: GithubPull
  /// Its place on the stack it's listed under.
  var step: Int?

  var body: some View {
    NavigationLink(value: Route.pull(pull.repository, pull.number)) {
      HStack(alignment: .top, spacing: 8) {
        if let step {
          StackStep { Text("\(step)").font(.mono(11, weight: .bold)) }
            .accessibilityLabel("Part \(step) of \(pull.stack?.size ?? step)")
        }

        PullRow(pull: pull)
      }
    }
    .swipeActions {
      if let link = URL(string: pull.url) {
        Link(destination: link) { Label("GitHub", systemImage: "safari") }.tint(Palette.blue)
      }
    }
  }
}

/// A stack's pull requests under one heading, as the web's `StackGroup`: folded unless a part needs
/// work, and opened, each part with its place in the stack, top first, down to the branch it targets.
private struct StackRows: View {
  let stack: PullStackGroup
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var expanded: Bool

  init(stack: PullStackGroup) {
    self.stack = stack
    _expanded = State(initialValue: stack.attention)
  }

  var body: some View {
    DisclosureGroup(isExpanded: $expanded.animation(.snappy)) {
      ForEach(stack.pulls) { PullLink(pull: $0, step: $0.stack?.position) }

      if stack.pulls.last?.stack?.position == 1, let base = stack.pulls.last?.base {
        HStack(spacing: 8) {
          StackStep { Image(systemName: "arrow.triangle.branch").font(.system(size: 10, weight: .semibold)) }
          Text(base).font(.mono(12)).foregroundStyle(Palette.muted)
            .padding(.horizontal, 6).padding(.vertical, 2)
            .background(Palette.panelLight, in: .rect(cornerRadius: 4))
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Based on \(base)")
      }
    } label: {
      HStack(spacing: 8) {
        Image(systemName: "square.stack.3d.up").foregroundStyle(Palette.muted)
        Text("Stack \(stack.number.issueReference)").foregroundStyle(Palette.text)
        Text(stack.pulls.count == stack.size ? "\(stack.size)" : "\(stack.pulls.count) of \(stack.size)")
          .font(.caption.monospacedDigit()).foregroundStyle(Palette.dim)
        CheckMark(state: stack.checks, size: 13)
      }
      .font(.subheadline.weight(.medium))
    }
    .tint(Palette.dim)
  }
}

/// A stop on a stack's timeline: a part's place, or the base branch at its foot.
struct StackStep<Mark: View>: View {
  @ViewBuilder let mark: Mark

  var body: some View {
    mark.foregroundStyle(Palette.muted)
      .frame(width: 20, height: 20)
      .background(Palette.panelLight, in: .circle)
      .padding(.top, 2)
  }
}

/// A pull request as the web's list rows show it: its state, title, number, author and branch, when
/// it changed and its place in a stack, its labels, then whether a chat links it, its review and its
/// checks.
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
          WrappingRow(spacing: 6) {
            ForEach(pull.labels, id: \.name) { label in
              HStack(spacing: 4) {
                Circle().fill(label.color.flatMap { Color(hexString: $0) } ?? Palette.dim).frame(width: 7, height: 7)
                Text(label.name).lineLimit(1)
              }
              .font(.caption2)
              .foregroundStyle(Palette.muted)
              .padding(.horizontal, 7)
              .padding(.vertical, 2)
              .background(Palette.panelLight, in: .capsule)
              .fixedSize()
            }
          }
        }

        HStack(spacing: 10) {
          if pull.linked == true {
            Image(systemName: "link").foregroundStyle(Palette.accent).accessibilityLabel("Linked to a chat")
          }

          if pull.mergeable == "conflicting" { badge("Conflicts", stage: "stopped") }

          if let review = pull.review.badge { badge(review.label, stage: review.stage) }

          CheckMark(state: pull.checks)
        }
        .padding(.top, 2)
      }
    }
    .padding(.vertical, 2)
  }

  private func badge(_ label: String, stage: String) -> some View {
    Text(label).font(.caption.weight(.semibold)).lineLimit(1)
      .padding(.horizontal, 8).padding(.vertical, 3)
      .stageColors(stage)
  }
}

extension GithubRun {
  /// The run's commit title, or its workflow's name when it has none.
  var heading: String { title.isEmpty ? workflow : title }

  /// What started it, in words: `pull_request` reads "pull request".
  var trigger: String { event.replacingOccurrences(of: "_", with: " ") }
}

/// An Actions run as the list shows it.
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
  }
}
