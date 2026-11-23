import SwiftUI
import VisorKit

/// The checked-out branch, how far it is ahead of and behind its upstream and main, and a menu of what
/// moves it: Pull, Push and Rebase onto main, each previewed.
struct GitBranchRow: View {
  let git: GitModel
  let status: GitStatus
  let client: VisorClient?

  var body: some View {
    Menu {
      GitBranchActions(git: git, status: status, client: client)

      if let branch = status.branch {
        let focused = git.filters.focus.contains(branch)

        Button(focused ? "Unfocus" : "Focus", systemImage: "scope") {
          Task { await git.toggle(focus: branch, client) }
        }
      }
    } label: {
      HStack(spacing: 10) {
        Image(systemName: "arrow.triangle.branch").foregroundStyle(Palette.accent)

        VStack(alignment: .leading, spacing: 4) {
          Text(status.branch ?? status.head.map { "Detached at \(String($0.prefix(7)))" } ?? "No commits yet")
            .font(.mono(14)).foregroundStyle(Palette.text).lineLimit(1).truncationMode(.middle)

          HStack(spacing: 6) {
            if let upstream = status.upstream { GitDistanceBadge(distance: upstream, label: upstream.name) }
            if let main = status.main { GitDistanceBadge(distance: main, label: main.name) }
          }
        }

        Spacer(minLength: 0)
        Image(systemName: "chevron.up.chevron.down").font(.caption).foregroundStyle(Palette.dim)
      }
      .contentShape(.rect)
    }
    .accessibilityLabel(spoken)
    .accessibilityIdentifier("git-branch")
  }

  private var spoken: String {
    let distances = [status.upstream, status.main].compactMap { $0 }.map {
      "\($0.ahead) ahead of and \($0.behind) behind \($0.name)"
    }

    return ([status.branch ?? "Detached HEAD"] + distances).joined(separator: ", ")
  }
}

/// Commits a branch has that another hasn't, and the other way round.
struct GitDistanceBadge: View {
  let distance: GitDistance
  let label: String

  var body: some View {
    HStack(spacing: 4) {
      Text(label).foregroundStyle(Palette.dim).lineLimit(1).truncationMode(.middle)
      // As lazygit colours them: commits to push green, commits to pull yellow, none muted.
      Text("↑\(distance.ahead)").foregroundStyle(distance.ahead > 0 ? Palette.green : Palette.muted)
      Text("↓\(distance.behind)").foregroundStyle(distance.behind > 0 ? Palette.yellow : Palette.muted)
    }
    .font(.mono(11))
    .padding(.horizontal, 7)
    .frame(height: 20)
    .overlay(Capsule().strokeBorder(Palette.border))
  }
}

/// Pull, Push to each remote, and Rebase onto main, each through its preview.
struct GitBranchActions: View {
  let git: GitModel
  let status: GitStatus
  let client: VisorClient?

  var body: some View {
    if status.upstream?.behind == 0 {
      Button("Up to date", systemImage: "checkmark") {}.disabled(true)
    } else {
      Button("Pull", systemImage: "arrow.down") { ask(.pull) }
    }

    if let branch = status.branch {
      ForEach(status.remotes, id: \.self) { remote in
        Button(status.remotes.count == 1 ? "Push" : "Push to \(remote)", systemImage: "arrow.up") {
          ask(.push(branch, to: remote))
        }
      }
    }

    // A branch with everything on main has nothing to rebase onto it.
    if let main = status.main {
      Button("Rebase onto \(main.name)", systemImage: "arrow.triangle.pull") { ask(.rebase(onto: main.name)) }
        .disabled(main.behind == 0)
    }
  }

  private func ask(_ action: GitAction) { Task { await git.ask(action, client) } }
}

/// The ⋯ menu: Commit, which opens the message field, the branch's moves, and new and deleted branches.
struct GitMenu: View {
  let git: GitModel
  let client: VisorClient?

  var body: some View {
    Menu("Git options", systemImage: "ellipsis") { GitMenuItems(git: git, client: client) }
  }
}

/// The ⋯ menu's Git actions, for a menu that holds others too.
struct GitMenuItems: View {
  let git: GitModel
  let client: VisorClient?

  var body: some View {
    Group {
      if let status = git.status.value {
        Button("Commit…", systemImage: "checkmark.circle") { git.composingCommit = true }
          .disabled(status.staged.isEmpty)

        Section { GitBranchActions(git: git, status: status, client: client) }

        Section {
          Button("New branch…", systemImage: "plus") { git.namingBranch = true }
          Button("Delete a branch…", systemImage: "trash") { git.deletingBranch = true }
        }
      }

      Button("Refresh", systemImage: "arrow.clockwise") { Task { await git.refresh(client) } }
    }
  }
}

/// A rebase, merge or cherry-pick that stopped on conflicts: Continue once they're fixed, Abort, or
/// ask Visor to resolve them.
struct GitOperationBanner: View {
  let git: GitModel
  let operation: GitOperation
  let client: VisorClient?

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      Label(title, systemImage: "exclamationmark.triangle.fill")
        .font(.headline).foregroundStyle(Palette.yellow)

      if !operation.conflicts.isEmpty {
        Text(operation.conflicts.joined(separator: "\n")).font(.mono(12)).foregroundStyle(Palette.muted)
      }

      HStack(spacing: 8) {
        // Whichever comes next is the prominent one: resolving, then continuing once nothing conflicts.
        if operation.conflicts.isEmpty {
          Button("Continue") { Task { await git.ask(.continue, client) } }
            .buttonStyle(.glassProminent)
        } else {
          Button("Ask Visor to resolve", systemImage: "sparkles") {
            Task { await git.askVisor(.resolve, client) }
          }
          .buttonStyle(.glassProminent)

          Button("Continue") {}
            .buttonStyle(.glass)
            .disabled(true)
        }

        Button("Abort", role: .destructive) { Task { await git.ask(.abort, client) } }
          .buttonStyle(.glass)
      }
      .controlSize(.small)
      .disabled(git.working)
    }
    .padding(.vertical, 4)
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("git-operation")
  }

  private var title: String {
    let step = operation.step.flatMap { step in operation.total.map { " (\(step) of \($0))" } } ?? ""
    let onto = operation.onto.map { " onto \($0)" } ?? ""
    let count = operation.conflicts.count
    let stopped = count == 0 ? "is waiting to continue" : "stopped on \(count) \(count == 1 ? "conflict" : "conflicts")"

    return "\(operation.kind.capitalized)\(onto)\(step) \(stopped)"
  }
}
