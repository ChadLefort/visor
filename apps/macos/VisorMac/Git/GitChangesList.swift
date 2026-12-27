import SwiftUI
import VisorKit

struct GitChangesList: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var conversation: ConversationModel?
  let git: GitModel
  let client: VisorClient?
  let open: (GitFileChange, _ staged: Bool) -> Void
  @State private var staged = GitChangeSide()
  @State private var unstaged = GitChangeSide()
  @State private var chosen: ChangeRow?
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var naming = false
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var deleting = false
  @AppStorage("git.changes.list") private var listed = false

  var body: some View {
    let status = git.status.value

    VStack(spacing: 0) {
      if let status {
        HStack(spacing: Space.xs) {
          GitBranchRow(git: git, status: status, client: client)

          Button(
            listed ? "Show as a tree" : "Show as a list", systemImage: listed ? "list.bullet.indent" : "list.bullet"
          ) {
            DeskMotion.panel { listed.toggle() }
          }
          .labelStyle(.iconOnly)
          .buttonStyle(HoverRowStyle(radius: 6))
          .foregroundStyle(Palette.muted)
          .fixedSize()
          .hint(listed ? "Show as a tree" : "Show as a list")

          Menu("More", systemImage: "ellipsis") {
            GitMenuItems(git: git, client: client, naming: $naming, deleting: $deleting)
          }
          .menuStyle(.button)
          .menuIndicator(.hidden)
          .labelStyle(.iconOnly)
          .buttonStyle(HoverRowStyle(radius: 6))
          .foregroundStyle(Palette.muted)
          .fixedSize()
          .hint("More")
          .gitBranchPrompts(git, client: client, naming: $naming, deleting: $deleting)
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
            .font(.desk(.caption))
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
      .font(.desk(.caption))
      .foregroundStyle(Palette.accent)
      .disabled(git.working)
    }
    .changeRow()
    .selectionDisabled()

    let tree = side.wrappedValue.tree

    // oxlint-disable-next-line visor/comments -- a List walks every row again when a row isn't always a single view
    // The stack makes each row one view whatever is inside, so a row that changes doesn't have them all counted.
    ForEach(listed ? tree.files : tree.rows(side.wrappedValue.browsing)) { row in
      let tag = ChangeRow(path: row.path, staged: isStaged, directory: row.kind == .directory)

      HStack(spacing: 0) {
        if tag.directory {
          FileTreeDirectoryRow(row: row, browsing: side.browsing).buttonStyle(GitRowStyle(chosen: chosen == tag))
        } else if let file = side.wrappedValue.files[row.path] {
          GitFileRow(
            row: row, file: file, listed: listed, isStaged: isStaged,
            chosen: chosen == tag || git.opening == .file(row.path, staged: isStaged), git: git, client: client
          ) {
            open(file, isStaged)
          }
          .paneLiftable(row.path, name: row.name, pages: editorPages(file))
        }
      }
      .changeRow()
      .tag(tag)
    }
  }

  private func editorPages(_ file: GitFileChange) -> (() -> [Route]?)? {
    guard let folder = conversation?.folder ?? (git.target.directory.isEmpty ? nil : git.target.directory),
      file.change != "deleted"
    else { return nil }

    let directory = CodeDirectory(path: folder, name: (folder as NSString).lastPathComponent)

    return { Place.code.path + [.editor(directory, file.path)] }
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
  let listed: Bool
  let isStaged: Bool
  let chosen: Bool
  let git: GitModel
  let client: VisorClient?
  let open: () -> Void
  @State private var hovering = false

  var body: some View {
    Button(action: open) {
      FileTreeLabel(row: row, detail: detail) {
        HStack(spacing: Space.xs) {
          if hovering { actions.labelStyle(.iconOnly).buttonStyle(.borderless) }

          GitChangeCounts(file: file)
        }
      }
      .padding(.leading, listed ? -Space.md : 0)
    }
    .buttonStyle(GitRowStyle(chosen: chosen))
    .onRestingHover { hovering = $0 }
    .itemActions { actions }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(GitChangeCounts.spoken(row.name, file))
    .accessibilityAddTraits(.isButton)
    .accessibilityAction(named: isStaged ? "Unstage" : "Stage", flip)
    .accessibilityIdentifier("\(isStaged ? "staged" : "unstaged"):\(file.path)")
  }

  private var detail: String? {
    let folder = listed ? (row.path as NSString).deletingLastPathComponent : ""
    let parts = [folder, file.from.map { "from \($0)" } ?? ""].filter { !$0.isEmpty }

    return parts.isEmpty ? nil : parts.joined(separator: " · ")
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

private struct GitRowStyle: PrimitiveButtonStyle {
  var chosen = false

  func makeBody(configuration: Configuration) -> some View {
    RowButton(configuration: configuration) { label, pressed in
      label
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Space.xs)
        .padding(.vertical, Space.xxs + 2)
        .frame(minHeight: Space.xxl)
        .rowHighlight(chosen: chosen, pressed: pressed, radius: Space.sm)
    }
  }
}
