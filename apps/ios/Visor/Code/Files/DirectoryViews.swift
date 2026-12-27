import SwiftUI
import VisorKit

struct CodeView: View {
  @Environment(AppModel.self) private var app
  @State private var directories = Resource<[CodeDirectory]>()
  @State private var finderKind: CodeFinderState.PickerKind?
  @State private var openedTarget: OpenedCodeFile?

  var body: some View {
    List {
      ForEach(directories.value ?? []) { directory in
        NavigationLink(value: Route.directory(directory)) {
          HStack(spacing: 12) {
            RowIcon(symbol: directory.detail?.hasPrefix("Worktree") == true ? "arrow.triangle.branch" : "folder")

            VStack(alignment: .leading, spacing: 1) {
              Text(directory.name).font(.mono(15)).foregroundStyle(Palette.text).lineLimit(1)
              if let detail = directory.detail { Text(detail).font(.caption).foregroundStyle(Palette.dim) }
            }
          }
        }
      }
      .listRowBackground(Palette.panel)
    }
    .listScreen()
    .pageTitle("Code")
    .toolbar {
      if directories.value?.isEmpty == false {
        ToolbarItemGroup(placement: .topBarTrailing) {
          Button("Find file", systemImage: "doc.text.magnifyingglass") { finderKind = .files }
          Button("Search code", systemImage: "magnifyingglass") { finderKind = .grep }
        }
      }
    }
    #if DEBUG
      .task(id: directories.value?.isEmpty) {
        if directories.value?.isEmpty == false, DemoMode.panel == "finder" {
          finderKind = .files
        }
      }
    #endif
    .sheet(item: $finderKind) { kind in
      if let list = directories.value, let first = list.first {
        PhoneCodeFinderSheet(initialKind: kind, directory: first, directories: list) { dir, path, line in
          openedTarget = OpenedCodeFile(directory: dir, path: path, line: line)
        }
      }
    }
    .navigationDestination(item: $openedTarget) { target in
      EditorScreen(directory: target.directory, path: target.path, line: target.line)
        .toolbarTitleDisplayMode(.inline)
        .ignoresOtherPanesKeyboard()
    }
    .overlay {
      if directories.value?.isEmpty == true {
        ContentUnavailableView(
          "No directories", systemImage: "folder", description: Text("Add a project in Visor to see its files here."))
      } else {
        ResourceStatus(resource: directories, failure: "Can't read the directories")
      }
    }
    .task { await directories.load(app.client) { _ in try await app.queries.fetch(CodeService.directories) } }
  }
}

private struct OpenedCodeFile: Identifiable, Hashable {
  let directory: CodeDirectory
  let path: String
  let line: Int?

  var id: String { "\(directory.path):\(path):\(line ?? 0)" }
}

extension CodeFinderState.PickerKind: Identifiable {
  var id: String { rawValue }
}

struct DirectoryView: View {
  @Environment(AppModel.self) private var app
  let directory: CodeDirectory
  @State private var mode: GitMode
  @State private var git: GitModel
  @State private var fileQuery = ""
  @State private var historyQuery = ""
  @State private var finderKind: CodeFinderState.PickerKind?
  @State private var openedTarget: OpenedCodeFile?

  init(directory: CodeDirectory, changes: Bool) {
    self.directory = directory
    _mode = State(initialValue: changes ? .changes : .files)
    _git = State(initialValue: GitModel(target: .directory(directory.path)))
  }

  var body: some View {
    Group {
      switch mode {
      case .files: DirectoryFiles(directory: directory, query: fileQuery)
      case .changes: GitChangesList(git: git, client: app.client) { git.opening = .file($0.path, staged: $1) }
      case .history: GitHistoryList(git: git, client: app.client, query: historyQuery) { git.opening = .commit($0) }
      }
    }
    .pageTitle(directory.name, subtitle: directory.detail ?? "")
    .navigationBarTitleDisplayMode(.inline)
    .pinnedBar(.top) { GitModePicker(mode: $mode, git: git) }
    .searchInBar(text: mode == .files ? $fileQuery : $historyQuery, enabled: mode != .changes) {
      if mode == .files {
        SearchField("Files", text: $fileQuery, identifier: "file-search")
      } else {
        GitHistorySearch(git: git, client: app.client, text: $historyQuery)
      }
    }
    .pinnedBar(.bottom, inset: false) {
      if mode == .changes {
        GitActionBar {
          Button("Ask Visor to commit", systemImage: "sparkles") { Task { await git.askVisor(.commit, app.client) } }
            .disabled(git.status.value.map { $0.staged.isEmpty && $0.unstaged.isEmpty } ?? true)

          Button("Commit", systemImage: "checkmark.circle") { git.composingCommit = true }
            .glassButton(prominent: true)
            .disabled(git.status.value?.staged.isEmpty ?? true)
            .accessibilityIdentifier("git-commit")
        }
      }
    }
    .toolbar {
      if mode == .files {
        ToolbarItemGroup(placement: .topBarTrailing) {
          Button("Find file", systemImage: "doc.text.magnifyingglass") { finderKind = .files }
          Button("Search code", systemImage: "magnifyingglass") { finderKind = .grep }
        }
      } else {
        ToolbarItem(placement: .topBarTrailing) { GitMenu(git: git, client: app.client) }
      }
    }
    .sheet(item: $finderKind) { kind in
      PhoneCodeFinderSheet(initialKind: kind, directory: directory) { dir, path, line in
        openedTarget = OpenedCodeFile(directory: dir, path: path, line: line)
      }
    }
    .navigationDestination(item: $openedTarget) { target in
      EditorScreen(directory: target.directory, path: target.path, line: target.line)
        .toolbarTitleDisplayMode(.inline)
        .ignoresOtherPanesKeyboard()
    }
    .gitPrompts(git, client: app.client, isActive: git.opening == nil)
    .gitDestinations(git, client: app.client)
    .navigationDestination(item: Binding(get: { git.asked }, set: { git.asked = $0 })) {
      ConversationView(key: $0).ignoresOtherPanesKeyboard().toolbarVisibility(.hidden, for: .tabBar)
    }
    .task { await git.refresh(app.client.map { app.queries(for: $0) }) }
  }
}

private struct DirectoryFiles: View {
  @Environment(AppModel.self) private var app
  let directory: CodeDirectory
  let query: String
  @State private var tree = Resource<CodeTree>()
  @State private var layout: FileTree?
  @State private var browsing = FileTree.Browsing()

  var body: some View {
    let rows = layout?.rows(browsing) ?? []

    List {
      if !rows.isEmpty {
        Section {
          FileTreeRows(rows: rows, browsing: $browsing) { fileRow($0) }
        }
        .listRowBackground(Palette.panel)
      }
    }
    .listScreen()
    .onChange(of: query, initial: true) { browsing.query = query }
    .onChange(of: browsing.open) { OpenDirectories.keep(browsing.open, for: directory.path) }
    .toolbar {
      ToolbarItem(placement: .topBarTrailing) {
        Button("Collapse all", systemImage: "rectangle.compress.vertical") { browsing.open = [] }
          .disabled(browsing.open.isEmpty || browsing.searching)
      }
    }
    .overlay {
      if layout != nil, browsing.searching, rows.isEmpty {
        ContentUnavailableView.search(text: browsing.query)
      } else {
        ResourceStatus(resource: tree, failure: "Can't read \(directory.name)")
      }
    }
    .task {
      browsing.open = OpenDirectories.read(directory.path)
      await load()

      guard let changes = app.client?.codeChanges(in: directory.path) else { return }

      for await _ in changes {
        app.queries.invalidate(CodeService.tree(directory.path).key)
        await load()

        do { try await Task.sleep(for: .seconds(1)) } catch { return }
      }
    }
    .ringRefreshable { await load() }
  }

  private func fileRow(_ row: FileTree.Row) -> some View {
    NavigationLink(value: Route.editor(directory, row.path)) {
      FileTreeLabel(row: row) {
        if let status = row.status {
          Text(FileIcon.letter(status)).font(.mono(12, weight: .bold)).foregroundStyle(FileIcon.tint(status))
        }
      }
    }
    .accessibilityIdentifier("file:\(row.path)")
  }

  private func load() async {
    await tree.load(app.client) { _ in try await app.queries.fetch(CodeService.tree(directory.path)) }

    guard let read = tree.value else { return }

    layout = await Task.detached { FileTree(read) }.value
  }
}
