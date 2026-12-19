import SwiftUI
import VisorKit

struct CodeSidebar: View {
  @Environment(AppModel.self) private var app
  @Environment(\.windowVisibility) private var window
  private let session = CodeSession.shared
  @State private var editorProblem: String?
  @State private var picked: String?

  var body: some View {
    VStack(spacing: 0) {
      DirectorySwitcher(session: session) { openInEditor(nil) }
        .padding(.bottom, Space.sm)

      HStack(spacing: Space.sm) {
        Text("Files").sectionLabel()
        Spacer()

        Button("Collapse all", systemImage: "rectangle.compress.vertical") {
          DeskMotion.panel { session.collapseAll() }
        }
        .labelStyle(.iconOnly)
        .buttonStyle(.plain)
        .foregroundStyle(Palette.dim)
        .help("Collapse all folders")
        .disabled(session.browsing.open.isEmpty)
      }
      .padding(.horizontal, Space.xs)
      .padding(.top, Space.xs)

      tree.overlay { ResourceStatus(resource: session.files, failure: "Can't read the files", ghosted: true) }

      if let status = session.status { ChangesFooter(status: status) }
    }
    .padding(.horizontal, Space.sm)
    .alert(
      "Couldn't open the editor",
      isPresented: Binding(get: { editorProblem != nil }, set: { if !$0 { editorProblem = nil } })
    ) {
      Button("OK", role: .cancel) {}
    } message: {
      Text(editorProblem ?? "")
    }
    .onChange(of: session.editor.active) { if let active = session.editor.active { session.reveal(active) } }
    .task(id: session.directory?.path) {
      while !Task.isCancelled {
        await session.refresh(app.client)

        do { try await Task.sleep(for: .seconds(15)) } catch { return }

        await window.seen()
      }
    }
  }

  private var tree: some View {
    let rows = session.files.value?.rows(session.browsing) ?? []

    return List(selection: $picked) {
      if session.files.loading, session.directory != nil || session.directories.loading {
        ForEach(Array(GhostSamples.fileRows.enumerated()), id: \.offset) { index, row in
          CodeTreeRow(row: row, shown: false).ghostRow(index, label: "Loading the files")
            .listRowInsets(EdgeInsets(top: 0, leading: 0, bottom: 0, trailing: 0))
            .listRowSeparator(.hidden)
        }
      }

      ForEach(rows) { row in
        CodeTreeRow(row: row, shown: row.path == session.editor.active)
          .contentShape(.rect)
          .onTapGesture {
            picked = row.path
            act(row)
          }
          .accessibilityAddTraits(.isButton)
          .accessibilityAction(.default) { act(row) }
          .itemActions {
            if row.kind == .directory {
              Button(row.isOpen ? "Collapse" : "Expand", systemImage: "folder") { act(row) }
            } else {
              Button("Open", systemImage: "doc") { session.open(row.path) }
              Button("Open in \(ExternalEditor.name)", systemImage: "arrow.up.forward.app") { openInEditor(row.path) }
            }

            Divider()
            Button("Copy Path", systemImage: "doc.on.doc") { Clipboard.copy(row.path) }
          }
          .listRowInsets(EdgeInsets(top: 0, leading: 0, bottom: 0, trailing: 0))
          .listRowSeparator(.hidden)
          .tag(row.path)
      }
    }
    .listStyle(.sidebar)
    .scrollContentBackground(.hidden)
    .focusSection()
    .environment(\.defaultMinListRowHeight, 30)
    .environment(\.sidebarRowSize, .small)
    .onKeyPress(.return) { act(on: picked, in: rows) { _ in true } }
    .onKeyPress(.rightArrow) { act(on: picked, in: rows) { $0.kind == .directory && !$0.isOpen } }
    .onKeyPress(.leftArrow) { act(on: picked, in: rows) { $0.kind == .directory && $0.isOpen } }
  }

  private func act(on path: String?, in rows: [FileTree.Row], when: (FileTree.Row) -> Bool) -> KeyPress.Result {
    guard let row = rows.first(where: { $0.path == path }), when(row) else { return .ignored }

    act(row)

    return .handled
  }

  private func act(_ row: FileTree.Row) {
    if row.kind == .directory {
      DeskMotion.panel { session.toggle(row.path) }
    } else {
      session.open(row.path)
    }
  }

  private func openInEditor(_ path: String?) {
    guard let client = app.client, let folder = session.directory?.path else { return }

    Task {
      do {
        try await ExternalEditor.open(client: client, folder: folder, path: path)
      } catch {
        editorProblem = ExternalEditor.message(error)
      }
    }
  }
}

extension GhostSamples {
  fileprivate static let fileRows =
    decode(
      #"{"files":[{"path":"designs/board.png"},{"path":"src/app.ts"},{"path":"styles/site.css"},{"path":"AGENTS.md"},{"path":"chambers.html"},{"path":"CHANGELOG.md"},{"path":"index.html"},{"path":"README.md"}]}"#,
      as: CodeTree.self
    )
    .map { FileTree($0).rows(FileTree.Browsing()) } ?? []
}

private struct DirectorySwitcher: View {
  let session: CodeSession
  let openInEditor: () -> Void
  @State private var open = false
  @State private var keyed: String?

  private static let editor = "editor"

  var body: some View {
    let directories = session.directories.value ?? []

    Button {
      open.toggle()
    } label: {
      HStack(spacing: 10) {
        Image(systemName: "book.closed").font(.system(size: 13)).foregroundStyle(Palette.muted)
        Text(session.directory?.name ?? "Choose a directory").font(.system(size: 14, weight: .semibold))
          .foregroundStyle(Palette.text)
          .lineLimit(1)
          .truncationMode(.middle)

        Spacer(minLength: Space.xxs)

        if let detail {
          Text(detail).font(.mono(12)).foregroundStyle(Palette.dim).lineLimit(1).truncationMode(.tail)
            .layoutPriority(-1)
        }

        Image(systemName: "chevron.down").font(.system(size: 9)).foregroundStyle(Palette.dim)
      }
      .padding(.horizontal, 14)
      .frame(height: 44)
      .background(Palette.text.opacity(0.065), in: .rect(cornerRadius: 14))
      .overlay { RoundedRectangle(cornerRadius: 14).strokeBorder(Palette.text.opacity(0.1)) }
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .disabled(directories.isEmpty)
    .help("Open another project or worktree")
    .popover(isPresented: $open, arrowEdge: .bottom) {
      PopoverPanel(width: PopoverWidth.rich) {
        PopoverHeading("Projects and worktrees")

        ForEach(directories) { directory in
          PopoverRow(
            directory.name, detail: directory.detail, selected: directory.path == session.directory?.path,
            highlighted: keyed == directory.path
          ) {
            pick(directory.path)
          } lead: {
            Image(systemName: "book.closed").font(.system(size: 13)).foregroundStyle(Palette.muted)
          }
        }

        if session.directory != nil {
          PopoverSeparator()
          PopoverRow("Open project in \(ExternalEditor.name)", highlighted: keyed == Self.editor) {
            pick(Self.editor)
          } lead: {
            ExternalEditor.mark.resizable().renderingMode(.template).scaledToFit().frame(width: 14, height: 14)
              .foregroundStyle(Palette.muted)
          }
        }
      }
      .popoverKeys(
        directories.map(\.path) + (session.directory == nil ? [] : [Self.editor]), highlighted: $keyed, choose: pick)
    }
  }

  private func pick(_ row: String) {
    open = false

    if row == Self.editor {
      openInEditor()
    } else if let directory = session.directories.value?.first(where: { $0.path == row }) {
      session.pick(directory)
    }
  }

  private var detail: String? {
    guard let directory = session.directory else { return nil }

    if let branch = session.status?.branch, branch != directory.name { return branch }

    return directory.detail
  }
}

private struct CodeTreeRow: View {
  let row: FileTree.Row
  let shown: Bool
  @State private var hovering = false

  private var tint: Color { FileIcon.tint(row.status, base: Palette.text) }

  var body: some View {
    HStack(spacing: Space.xs) {
      if row.kind == .directory {
        Image(systemName: "chevron.right")
          .font(.system(size: 10, weight: .semibold))
          .foregroundStyle(Palette.dim)
          .rotationEffect(.degrees(row.isOpen ? 90 : 0))
          .frame(width: 13)

        Image(systemName: "folder").font(.system(size: 13)).foregroundStyle(Palette.muted).frame(width: 16)
      } else {
        FileTypeIcon(path: row.path, size: 14).frame(width: 16)
      }

      Text(row.name).font(.mono(13)).foregroundStyle(tint).lineLimit(1).truncationMode(.middle)

      Spacer(minLength: Space.xxs)

      if let status = row.status {
        Text(FileIcon.letter(status)).font(.mono(11)).foregroundStyle(tint)
      } else if row.kind == .directory, row.holdsChanges, !row.isOpen {
        Circle().fill(Palette.yellow).frame(width: 6, height: 6).accessibilityLabel("Changed inside")
      }
    }
    .padding(.leading, Space.xs + CGFloat(min(row.depth, 8)) * Space.md)
    .background(alignment: .leading) {
      HStack(spacing: Space.md - 1) {
        ForEach(0..<min(row.depth, 8), id: \.self) { _ in Rectangle().fill(Palette.text.opacity(0.07)).frame(width: 1) }
      }
      .padding(.leading, Space.xs + 6)
    }
    .padding(.trailing, Space.sm)
    .frame(height: 30)
    .background(
      Palette.text.opacity(shown ? 0.1 : hovering ? 0.06 : 0),
      in: .rect(cornerRadius: Space.xs)
    )
    .onHover { hovering = $0 }
    .help(row.path)
    .accessibilityLabel(row.kind == .directory ? "\(row.name), directory" : row.name)
    .accessibilityValue(row.kind == .directory ? (row.isOpen ? "Expanded" : "Collapsed") : row.status ?? "")
    .accessibilityAddTraits(shown ? .isSelected : [])
  }
}

private struct ChangesFooter: View {
  let status: GitStatus

  private func summary(_ changed: Int) -> String {
    let changes = changed == 0 ? "No changes" : "\(changed) changed"

    guard let main = status.main, main.ahead > 0 else { return changes }

    return "\(changes) · \(main.ahead) ahead of \(main.name)"
  }

  var body: some View {
    let changed = Set((status.staged + status.unstaged).map(\.path)).count
    let added = (status.staged + status.unstaged).compactMap(\.added).reduce(0, +)
    let removed = (status.staged + status.unstaged).compactMap(\.removed).reduce(0, +)

    HStack(spacing: Space.sm) {
      Image(systemName: "arrow.triangle.branch").font(.system(size: 13)).foregroundStyle(Palette.accent)

      VStack(alignment: .leading, spacing: 2) {
        if let branch = status.branch {
          Text(branch).font(.system(size: 13, weight: .medium)).foregroundStyle(Palette.text).truncationMode(.middle)
        }

        Text(summary(changed)).font(.system(size: 11.5)).foregroundStyle(Palette.dim)
      }
      .lineLimit(1)
      .frame(maxWidth: .infinity, alignment: .leading)

      if added > 0 { Text("+\(added)").foregroundStyle(Palette.green) }
      if removed > 0 { Text("−\(removed)").foregroundStyle(Palette.red) }
    }
    .font(.mono(11.5))
    .monospacedDigit()
    .foregroundStyle(Palette.muted)
    .padding(.horizontal, Space.sm)
    .padding(.vertical, Space.md)
    .overlay(alignment: .top) { Rectangle().fill(Palette.text.opacity(0.07)).frame(height: 1) }
  }
}
