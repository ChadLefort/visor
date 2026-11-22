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
      Section {
        Picker("List", selection: $tab) {
          ForEach(Tab.allCases, id: \.self) { tab in Text(label(tab)).tag(tab) }
        }
        .pickerStyle(.segmented)
        .accessibilityIdentifier("github-tabs")
      }
      .listRowBackground(Color.clear)
      .listRowInsets(EdgeInsets())

      if tab == .actions ? runsRead.loading : pullsRead.loading {
        Section {
          if tab == .actions {
            ForEach(Array(GhostSamples.runs.enumerated()), id: \.offset) { index, run in
              ActionsRunRow(run: run).ghostRow(index, label: "Loading runs")
            }
          } else {
            ForEach(Array(GhostSamples.pulls.enumerated()), id: \.offset) { index, pull in
              PullRow(pull: pull).ghostRow(index, label: "Loading pull requests")
            }
          }
        } header: {
          RepositoryHeader(name: "visor/app", count: 5).ghost()
        }
        .listRowBackground(Palette.panel)
      }

      if tab == .actions {
        ForEach(byRepository(shownRuns), id: \.repository) { group in
          Section {
            ForEach(group.runs) { ActionsRunRow(run: $0) }
          } header: {
            RepositoryHeader(name: group.repository, count: group.runs.count)
          }
          .listRowBackground(Palette.panel)
        }
      } else {
        ForEach(GithubPulls.byRepository(shownPulls), id: \.repository) { group in
          Section {
            ForEach(group.pulls) { pull in
              NavigationLink(value: Route.pull(pull.repository, pull.number)) { PullRow(pull: pull) }
                .swipeActions {
                  if let link = URL(string: pull.url) {
                    Link(destination: link) { Label("GitHub", systemImage: "safari") }.tint(Palette.blue)
                  }
                }
            }
          } header: {
            RepositoryHeader(name: group.repository, count: group.pulls.count)
          }
          .listRowBackground(Palette.panel)
        }
      }
    }
    .listScreen()
    .navigationTitle("GitHub")
    .navigationSubtitle(pulls.map { "@\($0.login)" } ?? "")
    .toolbarTitleDisplayMode(.large)
    .searchable(text: $filter, prompt: tab == .actions ? "Filter runs" : "Filter pull requests")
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
        ([pull.title, pull.repository, pull.branch, "#\(pull.number)"] + pull.labels.map(\.name))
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
    await pullsRead.load(app.client) { try await $0.get("/api/github/pulls", as: GithubPulls.self) }

    if tab == .actions { await loadRuns() }
  }

  private func loadRuns() async {
    await runsRead.load(app.client) { try await $0.get("/api/github/runs", as: [GithubRun].self) }
  }
}

/// A repository's heading over its pull requests or runs.
private struct RepositoryHeader: View {
  let name: String
  let count: Int

  var body: some View {
    HStack(spacing: 6) {
      Image(systemName: "book.closed")
      Text(name).font(.mono(13)).textCase(nil)
      Text("\(count)").font(.caption.monospacedDigit()).foregroundStyle(Palette.dim)
    }
  }
}

/// A pull request's state as GitHub draws it: open in its review's colour, a draft grey, merged
/// purple, closed or conflicting red.
struct PullIcon: View {
  let pull: GithubPull

  var body: some View {
    Image(
      systemName: pull.state == .merged
        ? "arrow.triangle.merge" : pull.state == .closed ? "xmark.circle" : "arrow.triangle.pull"
    )
    .font(.system(size: 16, weight: .semibold))
    .foregroundStyle(Palette.stage(pull.conflicts ? "stopped" : pull.stage))
    .frame(width: 22)
    .accessibilityLabel(pull.conflicts ? "\(pull.statusLabel), conflicts with the base branch" : pull.statusLabel)
  }
}

/// A pull request as the lists show it: its state, title, number, author and branch, labels, and its
/// review and checks on the right.
struct PullRow: View {
  let pull: GithubPull

  var body: some View {
    HStack(alignment: .top, spacing: 10) {
      PullIcon(pull: pull).padding(.top, 2)

      VStack(alignment: .leading, spacing: 4) {
        Text(pull.title).foregroundStyle(Palette.text).lineLimit(2)

        HStack(spacing: 6) {
          Text("#\(pull.number)").font(.mono(12))
          Text(pull.author)

          if let stack = pull.stack {
            HStack(spacing: 2) {
              Image(systemName: "square.stack.3d.up")
              Text("\(stack.position)/\(stack.size)")
            }
            .accessibilityElement(children: .combine)
            .accessibilityLabel("\(stack.position) of \(stack.size) in stack #\(stack.number)")
          }

          Text(pull.updated.ago)
        }
        .font(.caption)
        .foregroundStyle(Palette.dim)
        .lineLimit(1)

        Text(pull.branch).font(.mono(11)).foregroundStyle(Palette.dim).lineLimit(1)

        if review != nil || !pull.labels.isEmpty {
          // Each keeps its own width and the row wraps, so a long list of labels never squeezes one.
          WrappingRow(spacing: 6) {
            if let review {
              Text(review.text).font(.caption2.weight(.semibold)).foregroundStyle(Palette.stage(review.stage))
                .lineLimit(1).fixedSize()
                .padding(.vertical, 2)
            }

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
      }

      Spacer(minLength: 4)

      CheckMark(state: pull.checks).padding(.top, 2)
    }
    .padding(.vertical, 2)
  }

  // Conflicts block the merge whatever the review says, so they show first.
  private var review: (text: String, stage: String)? {
    if pull.conflicts { return ("Conflicts", "stopped") }

    return pull.state == .open && !pull.draft && pull.review != .none ? (pull.statusLabel, pull.stage) : nil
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
