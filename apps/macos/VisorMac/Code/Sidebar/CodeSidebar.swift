import SwiftUI
import VisorKit

struct CodeSidebar: View {
  var session: CodeSession = .focused
  var area: VimArea = .sidebar
  @Environment(AppModel.self) private var app
  @Environment(VimFocus.self) private var vimFocus
  @Environment(\.windowVisibility) private var window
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
        .hint("Collapse all folders")
        .disabled(session.browsing.open.isEmpty)
      }
      .padding(.horizontal, SidebarSectionInsets.header)
      .padding(.top, Space.xs)

      tree.overlay { ResourceStatus(resource: session.files, failure: "Can't read the files", ghosted: true) }

      if let status = session.status {
        Button {
          session.gitOpen.toggle()
        } label: {
          ChangesFooter(status: status)
        }
        .buttonStyle(HoverRowStyle(radius: Space.sm))
        .modifier(CodeGitHint(session: session))
      }
    }
    .padding(.horizontal, SidebarSectionInsets.pane)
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
      async let files: Void = session.followFiles(app.client, in: window)
      async let status: Void = session.followStatus(app.client, in: window)

      _ = await (files, status)
    }
  }

  private var tree: some View {
    let rows = session.visibleRows

    return List(
      selection: Binding(
        get: { picked },
        set: { next in
          picked = next

          if !vimFocus.keyboardFocused, let next, let row = rows.first(where: { $0.path == next }) {
            ListRowClick.handleSelection { act(row) }
          }
        })
    ) {
      if session.files.loading, session.directory != nil || session.directories.loading {
        ForEach(Array(GhostSamples.fileRows.enumerated()), id: \.offset) { index, row in
          CodeTreeRow(row: row, shown: false, selected: false, area: area).ghostRow(index, label: "Loading the files")
            .listRowInsets(EdgeInsets(top: 0, leading: 0, bottom: 0, trailing: 0))
            .listRowSeparator(.hidden)
        }
      }

      ForEach(rows) { row in
        CodeTreeRow(row: row, shown: row.path == session.editor.active, selected: row.path == picked, area: area)
          .contentShape(.rect)
          .onTapGesture {
            ListRowClick.handleTap {
              picked = row.path
              act(row)
            }
          }
          .accessibilityAddTraits(.isButton)
          .accessibilityAction(.default) { act(row) }
          .itemActions {
            if row.kind == .directory {
              Button(row.isOpen ? "Collapse" : "Expand", systemImage: "folder") { act(row) }
            } else {
              Button("Open", systemImage: "doc") { session.open(row.path) }
              Button("Quick Look", systemImage: "eye") { quickLook(row.path) }

              if ExternalEditor.reaches(session.directory?.path) {
                Button("Open in \(ExternalEditor.name)", systemImage: "arrow.up.forward.app") { openInEditor(row.path) }
              }
            }

            Divider()
            Button("Copy path", systemImage: "doc.on.doc") { Clipboard.copy(row.path) }
          }
          .paneLiftable(
            row.path, name: row.name, pages: row.kind == .directory ? nil : { session.pages(at: row.path) }
          )
          .listRowInsets(EdgeInsets(top: 0, leading: 0, bottom: 0, trailing: 0))
          .listRowSeparator(.hidden)
          .listRowBackground(Color.clear)
          .tag(row.path)
      }
    }
    .listStyle(.sidebar)
    .padding(.horizontal, -Space.xs)
    .scrollContentBackground(.hidden)
    .scrollEdgeFades()
    .listSelectionHidden()
    .focusSection()
    .environment(\.defaultMinListRowHeight, 30)
    .environment(\.sidebarRowSize, .small)
    .onChange(of: vimFocus.focusedArea) { _, focused in
      if focused == area, picked == nil { picked = session.editor.active ?? rows.first?.path }
    }
    .onChange(of: rows.first?.path) { _, first in
      if vimFocus.focusedArea == area, picked == nil { picked = session.editor.active ?? first }
    }
    .onKeyPress(.return) { act(on: picked, in: rows) { _ in true } }
    .onKeyPress(.space) { preview(picked, in: rows) }
    .onKeyPress(.rightArrow) { act(on: picked, in: rows) { $0.kind == .directory && !$0.isOpen } }
    .onKeyPress(.leftArrow) { act(on: picked, in: rows) { $0.kind == .directory && $0.isOpen } }
  }

  private func preview(_ path: String?, in rows: [FileTree.Row]) -> KeyPress.Result {
    guard let row = rows.first(where: { $0.path == path }), row.kind == .file else { return .ignored }

    quickLook(row.path)

    return .handled
  }

  private func quickLook(_ path: String) {
    guard let client = app.client, let folder = session.directory?.path else { return }

    QuickLookPreview.shared.toggleCodeFile(path: path, in: folder, client: client, app: app)
  }

  private func act(on path: String?, in rows: [FileTree.Row], when: (FileTree.Row) -> Bool) -> KeyPress.Result {
    guard let row = rows.first(where: { $0.path == path }), when(row) else { return .ignored }

    act(row)

    return .handled
  }

  private func act(_ row: FileTree.Row) {
    CodeLog.info("tree act \(session.sessionLabel) kind=\(row.kind) path=\(row.path)")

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

struct CodeSidebarGhost: View {
  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      RoundedRectangle(cornerRadius: 14).fill(Palette.text.opacity(0.065)).frame(height: 44)
        .padding(.bottom, Space.sm)

      Text("Files").sectionLabel()
        .padding(.horizontal, SidebarSectionInsets.header)
        .padding(.vertical, Space.xs)

      ForEach(Array(GhostSamples.fileRows.enumerated()), id: \.offset) { index, row in
        CodeTreeRow(row: row, shown: false, selected: false, area: .sidebar).ghost(index)
      }

      Spacer(minLength: 0)
    }
    .padding(.horizontal, SidebarSectionInsets.pane)
  }
}

private struct DirectorySwitcher: View {
  @Environment(AppModel.self) private var app
  let session: CodeSession
  let openInEditor: () -> Void
  @State private var open = false
  @State private var keyed: String?

  private static let editor = "editor"

  private var offersEditor: Bool { ExternalEditor.reaches(session.directory?.path) }

  var body: some View {
    let directories = session.directories.value ?? []

    Button {
      open.toggle()
    } label: {
      HStack(spacing: 10) {
        mark(session.directory)

        VStack(alignment: .leading, spacing: 1) {
          Text(session.directory.map(name) ?? "Choose a directory").font(.desk(.row, weight: .semibold))
            .foregroundStyle(Palette.text)

          if let detail = session.directory?.detail {
            Text(detail).font(.desk(.caption)).foregroundStyle(Palette.dim)
          }
        }
        .lineLimit(1)
        .truncationMode(.middle)
        .frame(maxWidth: .infinity, alignment: .leading)

        Image(systemName: "chevron.down").font(.system(size: 9)).foregroundStyle(Palette.dim)
      }
      .padding(.horizontal, 14)
      .frame(height: 44)
      .background(Palette.text.opacity(0.065), in: .rect(cornerRadius: 14))
      .overlay { RoundedRectangle(cornerRadius: 14).strokeBorder(Palette.text.opacity(0.1)) }
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .vimKeyboardRing(radius: 14)
    .disabled(directories.isEmpty)
    .help("Open another project or worktree")
    .anchoredPopover(isPresented: $open, arrowEdge: .bottom) {
      PopoverPanel(width: PopoverWidth.rich) {
        PopoverHeading("Projects and worktrees")

        ForEach(directories) { directory in
          PopoverRow(
            name(directory), detail: directory.detail, selected: directory.path == session.directory?.path,
            highlighted: keyed == directory.path
          ) {
            pick(directory.path)
          } lead: {
            mark(directory)
          }
        }

        if offersEditor {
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
        directories.map(\.path) + (offersEditor ? [Self.editor] : []), highlighted: $keyed, choose: pick)
    }
  }

  @ViewBuilder
  private func mark(_ directory: CodeDirectory?) -> some View {
    if let project = app.knownProject(at: directory?.projectPath) {
      ProjectIcon(project: project, size: 16)
    } else {
      Image(systemName: "book.closed").font(.system(size: 13)).foregroundStyle(Palette.muted)
    }
  }

  private func name(_ directory: CodeDirectory) -> String {
    directory.mainCheckout == nil ? app.knownProject(at: directory.path)?.name ?? directory.name : directory.name
  }

  private func pick(_ row: String) {
    open = false

    if row == Self.editor {
      openInEditor()
    } else if let directory = session.directories.value?.first(where: { $0.path == row }) {
      session.pick(directory, client: app.client)
    }
  }
}

private struct CodeTreeRow: View {
  let row: FileTree.Row
  let shown: Bool
  let selected: Bool
  let area: VimArea
  @Environment(VimFocus.self) private var vimFocus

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

      Text(row.name).font(.mono(.body)).foregroundStyle(tint).lineLimit(1).truncationMode(.middle)

      Spacer(minLength: Space.xxs)

      if let status = row.status {
        Text(FileIcon.letter(status)).font(.mono(.tag)).foregroundStyle(tint)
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
    .rowHighlight(chosen: shown || selected, focused: selected && vimFocus.showsRing(in: area), radius: Space.sm)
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
          Text(branch).font(.desk(.body, weight: .medium)).foregroundStyle(Palette.text).truncationMode(.middle)
        }

        Text(summary(changed)).font(.desk(.caption)).foregroundStyle(Palette.dim)
      }
      .lineLimit(1)
      .frame(maxWidth: .infinity, alignment: .leading)

      if added > 0 { Text("+\(added)").foregroundStyle(Palette.green) }
      if removed > 0 { Text("−\(removed)").foregroundStyle(Palette.red) }
    }
    .font(.mono(.caption))
    .monospacedDigit()
    .foregroundStyle(Palette.muted)
    .padding(.horizontal, Space.sm)
    .padding(.vertical, Space.md)
    .overlay(alignment: .top) { Rectangle().fill(Palette.text.opacity(0.07)).frame(height: 1) }
  }
}
