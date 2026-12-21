import SwiftUI
import VisorKit

struct GitChangesList: View {
  @Environment(AppModel.self) private var app
  let git: GitModel
  let client: VisorClient?
  let open: (GitFileChange, _ staged: Bool) -> Void
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var staged = GitChangeSide()
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var unstaged = GitChangeSide()

  private var cloneVm: Vm? {
    guard case .directory(let folder) = git.target else { return nil }

    return app.queries[VmsService.list].value?.first { $0.folder == folder && $0.clone }
  }

  var body: some View {
    let status = git.status.value

    CardList {
      if let status {
        SwipeCard(inset: 16) {
          GitBranchRow(git: git, status: status, client: client).cardRowSurface()

          if let vm = cloneVm {
            PhoneVmFetchRow(vm: vm, git: git, client: client).cardRowSurface()
          }

          if let operation = status.operation {
            GitOperationBanner(git: git, operation: operation, client: client)
              .cardRowSurface()
          }

          if !status.agents.isEmpty {
            Label("Visor is working here. A commit can include its unfinished edits.", systemImage: "sparkles")
              .font(.subheadline)
              .foregroundStyle(Palette.muted)
              .cardRowSurface()
          }
        }

        if !status.staged.isEmpty {
          section("Staged", status.staged, side: $staged, isStaged: true)
        }

        if !status.unstaged.isEmpty {
          section("Unstaged", status.unstaged, side: $unstaged, isStaged: false)
        }
      }
    }
    .followsChanges(git, staged: $staged, unstaged: $unstaged)
    .task(id: git.target.directory) {
      if case .directory = git.target { await app.queries[VmsService.list].load() }
    }
    .ringRefreshable { await git.reload(client.map { app.queries(for: $0) }) }
  }

  @ViewBuilder
  private func section(
    _ title: String, _ changes: [GitFileChange], side: Binding<GitChangeSide>, isStaged: Bool
  )
    -> some View
  {
    let rows = side.wrappedValue.tree.rows(side.wrappedValue.browsing)

    HStack {
      Text(title).foregroundStyle(Palette.muted)
      Text("\(changes.count)").font(.mono(12)).foregroundStyle(Palette.dim)
      Spacer()
      Button(isStaged ? "Unstage all" : "Stage all") {
        Task { await git.flip(changes.map(\.path), staged: isStaged, client) }
      }
      .font(.subheadline.weight(.medium))
      .frame(minHeight: 44)
      .contentShape(.rect)
      .disabled(git.working)
    }
    .font(.subheadline.weight(.semibold))
    .cardHeader()

    SwipeCard(inset: 64) {
      ForEach(rows) { row in
        if row.kind == .directory {
          FileTreeDirectoryRow(row: row, browsing: side.browsing).buttonStyle(CardRowStyle())
        } else if let file = side.wrappedValue.files[row.path] {
          fileRow(row, file, isStaged: isStaged)
        }
      }
    }
  }

  private func fileRow(_ row: FileTree.Row, _ file: GitFileChange, isStaged: Bool) -> some View {
    Button {
      open(file, isStaged)
    } label: {
      FileTreeLabel(row: row, detail: file.from.map { "from \($0)" }) { GitChangeCounts(file: file) }
    }
    .buttonStyle(CardRowStyle())
    .iconSwipeActions(edge: .leading, allowsFullSwipe: true) {
      Button(isStaged ? "Unstage" : "Stage", systemImage: isStaged ? "minus.circle" : "plus.circle") {
        Task { await git.flip([file.path], staged: isStaged, client) }
      }
      .swipe(isStaged ? .undo : .done)
    }
    .iconSwipeActions(edge: .trailing) {
      if !isStaged {
        Button("Discard", systemImage: "arrow.uturn.backward") {
          Task { await git.ask(.discard([file.path]), client) }
        }
        .swipe(.destroy)
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(GitChangeCounts.spoken(row.name, file))
    .accessibilityAddTraits(.isButton)
    .accessibilityAction(named: isStaged ? "Unstage" : "Stage") {
      Task { await git.flip([file.path], staged: isStaged, client) }
    }
    .accessibilityIdentifier("\(isStaged ? "staged" : "unstaged"):\(file.path)")
  }
}
