import SwiftUI
import VisorKit

struct GitChangesList: View {
  @Environment(AppModel.self) private var app
  let git: GitModel
  let client: VisorClient?
  let open: (GitFileChange, _ staged: Bool) -> Void
  @State private var staged = GitChangeSide()
  @State private var unstaged = GitChangeSide()
  @State private var chosen: ChangeRow?

  var body: some View {
    let status = git.status.value

    VStack(spacing: 0) {
      if let status {
        HStack(spacing: Space.xs) {
          GitBranchRow(git: git, status: status, client: client)

          Menu("More", systemImage: "ellipsis") { GitMenuItems(git: git, client: client) }
            .menuStyle(.button)
            .menuIndicator(.hidden)
            .labelStyle(.iconOnly)
            .buttonStyle(HoverRowStyle(radius: 6))
            .foregroundStyle(Palette.muted)
            .fixedSize()
            .hint("More")
        }
        .padding(.vertical, Space.xs)

        SidebarDivider()
      }

      changes(status)
    }
  }

  private func changes(_ status: GitStatus?) -> some View {
    List(selection: $chosen) {
      if let status {
        if let operation = status.operation {
          GitOperationBanner(git: git, operation: operation, client: client).padding(.bottom, Space.xs).changeRow()
            .selectionDisabled()
        }

        if !status.agents.isEmpty {
          Label("Visor is working here. A commit can include its unfinished edits.", systemImage: "sparkles")
            .font(.system(size: 12))
            .foregroundStyle(Palette.muted)
            .padding(.horizontal, Space.xs)
            .padding(.vertical, Space.xs)
            .changeRow()
            .selectionDisabled()
        }

        if !status.staged.isEmpty { section("Staged", status.staged, side: $staged, isStaged: true, ruled: false) }

        if !status.unstaged.isEmpty {
          section("Unstaged", status.unstaged, side: $unstaged, isStaged: false, ruled: !status.staged.isEmpty)
        }
      }
    }
    .listStyle(.plain)
    .scrollContentBackground(.hidden)
    .contentMargins(.vertical, Space.xs, for: .scrollContent)
    .scrollEdgeFades()
    .listSelectionHidden()
    .onKeyPress(.return) {
      guard let chosen else { return .ignored }

      primary(chosen)

      return .handled
    }
    .focusSection()
    .followsChanges(git, staged: $staged, unstaged: $unstaged)
    .ringRefreshable { await git.reload(client.map { app.queries(for: $0) }) }
  }

  @ViewBuilder
  private func section(
    _ title: String, _ changes: [GitFileChange], side: Binding<GitChangeSide>, isStaged: Bool, ruled: Bool
  )
    -> some View
  {
    SidebarSectionHeader(title, count: changes.count, ruled: ruled) {
      Button(isStaged ? "Unstage all" : "Stage all") {
        Task { await git.flip(changes.map(\.path), staged: isStaged, client) }
      }
      .buttonStyle(.borderless)
      .font(.system(size: 12))
      .foregroundStyle(Palette.accent)
      .disabled(git.working)
    }
    .changeRow()
    .selectionDisabled()

    ForEach(side.wrappedValue.tree.rows(side.wrappedValue.browsing)) { row in
      if row.kind == .directory {
        let tag = ChangeRow(path: row.path, staged: isStaged, directory: true)

        FileTreeDirectoryRow(row: row, browsing: side.browsing).buttonStyle(GitRowStyle(chosen: chosen == tag))
          .changeRow()
          .tag(tag)
      } else if let file = side.wrappedValue.files[row.path] {
        let tag = ChangeRow(path: row.path, staged: isStaged, directory: false)

        GitFileRow(row: row, file: file, isStaged: isStaged, chosen: chosen == tag, git: git, client: client) {
          open(file, isStaged)
        }
        .changeRow()
        .tag(tag)
      }
    }
  }

  private func primary(_ row: ChangeRow) {
    if row.directory {
      DeskMotion.panel {
        if row.staged { staged.browsing.toggle(row.path) } else { unstaged.browsing.toggle(row.path) }
      }
    } else if let file = (row.staged ? staged : unstaged).files[row.path] {
      open(file, row.staged)
    }
  }
}

private struct ChangeRow: Hashable {
  let path: String
  let staged: Bool
  let directory: Bool
}

extension View {
  fileprivate func changeRow() -> some View {
    listRowInsets(EdgeInsets(top: 1, leading: 0, bottom: 1, trailing: 0))
      .listRowSeparator(.hidden)
      .listRowBackground(Color.clear)
  }
}

private struct GitFileRow: View {
  let row: FileTree.Row
  let file: GitFileChange
  let isStaged: Bool
  let chosen: Bool
  let git: GitModel
  let client: VisorClient?
  let open: () -> Void
  @State private var hovering = false

  var body: some View {
    Button(action: open) {
      FileTreeLabel(row: row, detail: file.from.map { "from \($0)" }) {
        HStack(spacing: Space.xs) {
          if hovering { actions.labelStyle(.iconOnly).buttonStyle(.borderless) }

          GitChangeCounts(file: file)
        }
      }
    }
    .buttonStyle(GitRowStyle(chosen: chosen))
    .onHover { hovering = $0 }
    .itemActions { actions }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(GitChangeCounts.spoken(row.name, file))
    .accessibilityAddTraits(.isButton)
    .accessibilityAction(named: isStaged ? "Unstage" : "Stage", flip)
    .accessibilityIdentifier("\(isStaged ? "staged" : "unstaged"):\(file.path)")
  }

  @ViewBuilder private var actions: some View {
    if !isStaged {
      Button("Discard", systemImage: "arrow.uturn.backward") { Task { await git.ask(.discard([file.path]), client) } }
    }

    Button(isStaged ? "Unstage" : "Stage", systemImage: isStaged ? "minus.circle" : "plus.circle", action: flip)
      .disabled(git.working)
  }

  private func flip() {
    Task { await git.flip([file.path], staged: isStaged, client) }
  }
}

private struct GitRowStyle: ButtonStyle {
  var chosen = false

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(.horizontal, Space.xs)
      .padding(.vertical, Space.xxs + 2)
      .frame(minHeight: Space.xxl)
      .contentShape(.rect)
      .rowHighlight(chosen: chosen, pressed: configuration.isPressed)
  }
}
