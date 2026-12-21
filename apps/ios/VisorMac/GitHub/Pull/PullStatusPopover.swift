import SwiftUI
import VisorKit

struct PullStatusPopover: View {
  let repository: String
  let detail: GithubPullDetail
  let busy: Bool
  let change: (GithubPullStatusAction) -> Void
  let merged: (GithubMergeOutcome) async -> Void
  @State private var open = false
  @State private var merging: PullMergeChoice?
  @State private var keyed: String?

  private var pull: GithubPull { detail.pull }

  private var actions: [GithubPullStatusAction] {
    GithubPullStatusAction.offered(state: pull.state, draft: pull.draft, editable: pull.editable == true)
  }

  private var mergeable: Bool { pull.state == .open && detail.merge?.choices.isEmpty == false }

  private static let merge = "merge"

  var body: some View {
    if actions.isEmpty && !mergeable {
      PullStatePill(pull: pull)
    } else {
      Button {
        merging = nil
        open.toggle()
      } label: {
        PullStatePill(pull: pull, chevron: true)
      }
      .buttonStyle(.plain)
      .disabled(busy)
      .accessibilityLabel("Status: \(PullStatePill.label(pull)). Change status")
      .accessibilityIdentifier("pull-status")
      .anchoredPopover(isPresented: $open, arrowEdge: .bottom) {
        if let merging, let merge = detail.merge {
          PullMergePanel(repository: repository, detail: detail, merge: merge, choice: merging) {
            self.merging = nil
          } merged: { outcome in
            open = false
            await merged(outcome)
          }
        } else {
          choices
        }
      }
    }
  }

  private var choices: some View {
    let rows = (mergeable ? [Self.merge] : []) + actions.map(\.rawValue)

    return PopoverPanel {
      PopoverHeading("Status", note: pull.statusLabel)

      if mergeable, let merge = detail.merge {
        PopoverRow("Merge…", highlighted: keyed == Self.merge) {
          pick(Self.merge, merge: merge)
        } lead: {
          Image(systemName: "arrow.triangle.merge").font(.system(size: 13)).foregroundStyle(Palette.green)
        }

        if !actions.isEmpty { PopoverSeparator() }
      }

      ForEach(actions) { action in
        PopoverRow(PullStatusMenu.label(action), highlighted: keyed == action.rawValue) {
          pick(action.rawValue, merge: detail.merge)
        } lead: {
          Image(systemName: PullStatusMenu.symbol(action)).font(.system(size: 13))
            .foregroundStyle(action == .close ? Palette.red : Palette.muted)
        }
      }
    }
    .popoverKeys(rows, highlighted: $keyed) { pick($0, merge: detail.merge) }
  }

  private func pick(_ row: String, merge: GithubMerge?) {
    if row == Self.merge, let merge {
      merging = PullMergeChoice(head: merge.head)
    } else if let action = GithubPullStatusAction(rawValue: row) {
      open = false
      change(action)
    }
  }
}

private struct PullMergePanel: View {
  @Environment(AppModel.self) private var app
  let repository: String
  let detail: GithubPullDetail
  let merge: GithubMerge
  let choice: PullMergeChoice
  let back: () -> Void
  let merged: (GithubMergeOutcome) async -> Void
  @State private var method: GithubMergeMethod?
  @State private var bypass = false
  @State private var sending = false
  @State private var problem: String?
  @State private var keyed: GithubMergeMethod?

  private var pull: GithubPull { detail.pull }
  private var parts: [GithubStack.Part] { GithubMerge.parts(of: pull.number, in: detail.stack) }
  private var stacked: Bool { parts.count > 1 }
  private var chosen: GithubMergeMethod? { method ?? merge.preferredChoice }
  private var moved: Bool { merge.head != choice.head }

  private var readiness: GithubMergeReadiness {
    merge.readiness(number: pull.number, draft: pull.draft, base: pull.base, parts: parts)
  }

  var body: some View {
    PopoverPanel(width: PopoverWidth.rich) {
      PopoverHeading(stacked ? "Merge \(parts.count) pull requests" : "Merge \(pull.number.issueReference)")

      VStack(alignment: .leading, spacing: Space.sm) {
        Label(
          readiness.reason ?? "Ready to merge.", systemImage: readiness.reason == nil ? "checkmark.circle" : "clock"
        )
        .foregroundStyle(readiness.reason == nil ? Palette.green : Palette.yellow)

        if moved {
          Label("A new commit came in. Look at it before merging.", systemImage: "exclamationmark.triangle")
            .foregroundStyle(Palette.yellow)
        } else if merge.status == .unstable {
          Label("Some checks are failing, though none are required.", systemImage: "exclamationmark.triangle")
            .foregroundStyle(Palette.yellow)
        }

        Text(summary).foregroundStyle(Palette.dim)

        if readiness.skippable {
          Toggle("Merge without waiting for requirements", isOn: $bypass)
            .toggleStyle(BoardSwitchStyle())
            .foregroundStyle(Palette.text)
        }
      }
      .font(.system(size: 13))
      .fixedSize(horizontal: false, vertical: true)
      .padding(.horizontal, Space.sm)
      .padding(.bottom, Space.sm)

      if stacked {
        PopoverSeparator()
        PopoverHeading("Pull requests")

        ForEach(parts) { part in
          HStack(spacing: Space.xs) {
            Text(part.number.issueReference).font(.mono(12.5)).foregroundStyle(Palette.dim)
            Text(part.title).font(.system(size: 13.5)).foregroundStyle(Palette.text).lineLimit(1)
          }
          .padding(.horizontal, Space.sm)
          .frame(height: 30)
        }
      }

      if merge.choices.count > 1 {
        PopoverSeparator()
        PopoverHeading("Method")

        ForEach(merge.choices) { item in
          PopoverRow(item.label, selected: item == chosen, highlighted: keyed == item) { method = item }
        }
      }

      if let problem {
        Label(problem, systemImage: "exclamationmark.triangle.fill").font(.system(size: 13))
          .foregroundStyle(Palette.red).padding(Space.sm)
      }

      HStack(spacing: Space.xs) {
        Button("Back", action: back).buttonStyle(BoardButtonStyle()).keyboardShortcut(.cancelAction)
        Spacer()
        Button(chosen?.label ?? "Merge", role: bypass ? .destructive : nil) { Task { await send() } }
          .buttonStyle(BoardButtonStyle(prominent: !bypass))
          .keyboardShortcut(.defaultAction)
          .disabled(sending || moved || chosen == nil || !readiness.allows(bypass: bypass))
          .accessibilityIdentifier("pull-merge-confirm")
      }
      .padding(Space.sm)
    }
    .popoverKeys(merge.choices.count > 1 ? merge.choices : [], highlighted: $keyed) { method = $0 }
  }

  private var summary: String {
    stacked
      ? "Merges them into \(detail.stack?.base ?? pull.base) on GitHub from the bottom up, stopping at the first one a rule blocks."
      : "Merges \(pull.branch) into \(pull.base) on GitHub."
  }

  private func send() async {
    guard let client = app.client, let chosen else { return }

    sending = true
    problem = nil

    defer { sending = false }

    do {
      let outcome = try await app.queries.mutate(
        GitHubService.merge(
          repository, pull.number, method: chosen, head: choice.head, bypass: readiness.skippable && bypass))

      await merged(outcome)
    } catch {
      problem = VisorError.reaching(client.host, failed: error)?.message
    }
  }
}

struct PullStatePill: View {
  let pull: GithubPull
  var chevron = false

  static func label(_ pull: GithubPull) -> String {
    switch pull.state {
    case .merged: "Merged"
    case .closed: "Closed"
    default: pull.draft ? "Draft" : "Open"
    }
  }

  var body: some View {
    HStack(spacing: Space.xs) {
      BranchMark(pull: pull, size: 15)
      Text(Self.label(pull)).lineLimit(1)

      if chevron { Image(systemName: "chevron.down").font(.system(size: 10, weight: .semibold)) }
    }
    .font(.system(size: 14, weight: .medium))
    .padding(.horizontal, Space.sm)
    .frame(height: 30)
    .stageColors(pull.stage)
  }
}
