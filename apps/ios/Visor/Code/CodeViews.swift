import SwiftUI
import VisorKit

struct CodeView: View {
  @Environment(AppModel.self) private var app
  @State private var directories = Resource<[CodeDirectory]>()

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
    .overlay {
      if directories.value?.isEmpty == true {
        ContentUnavailableView(
          "No directories", systemImage: "folder", description: Text("Add a project in Visor to see its files here."))
      } else {
        ResourceStatus(resource: directories, failure: "Can't read the directories")
      }
    }
    .task { await directories.load(app.client) { try await $0.codeDirectories() } }
  }
}

struct DirectoryView: View {
  @Environment(AppModel.self) private var app
  let directory: CodeDirectory
  @State private var mode = GitMode.files
  @State private var git: GitModel
  @State private var fileQuery = ""
  @State private var historyQuery = ""

  init(directory: CodeDirectory) {
    self.directory = directory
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
            .buttonStyle(.glassProminent)
            .disabled(git.status.value?.staged.isEmpty ?? true)
            .accessibilityIdentifier("git-commit")
        }
      }
    }
    .toolbar {
      if mode != .files { ToolbarItem(placement: .topBarTrailing) { GitMenu(git: git, client: app.client) } }
    }
    .gitPrompts(git, client: app.client, isActive: git.opening == nil)
    .gitDestinations(git, client: app.client)
    // Off the app's path, where the tab bar's rule can't see it, so this chat hides the bar itself.
    .navigationDestination(item: Binding(get: { git.asked }, set: { git.asked = $0 })) {
      ConversationView(key: $0).toolbarVisibility(.hidden, for: .tabBar)
    }
    .task { await git.refresh(app.client) }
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
    }
    .mascotRefreshable { await load() }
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
    await tree.load(app.client) { try await $0.codeTree(directory.path) }

    guard let read = tree.value else { return }

    layout = await Task.detached { FileTree(read) }.value
  }
}

enum OpenDirectories {
  private struct Kept: Codable {
    let folder: String
    let open: [String]
  }

  private static let limit = 30
  private static let keptKey = AccountDefaults.key("codeOpenFolders")

  private static var kept: [Kept] {
    UserDefaults.standard.data(forKey: Self.keptKey)
      .flatMap { try? JSONDecoder().decode([Kept].self, from: $0) } ?? []
  }

  static func read(_ directory: String) -> Set<String> {
    Set(kept.first { $0.folder == directory }?.open ?? [])
  }

  static func keep(_ open: Set<String>, for directory: String) {
    let others = kept.filter { $0.folder != directory }
    let next = (open.isEmpty ? others : [Kept(folder: directory, open: open.sorted())] + others).prefix(limit)

    if let data = try? JSONEncoder().encode(Array(next)) {
      UserDefaults.standard.set(data, forKey: Self.keptKey)
    }
  }
}

struct FileView: View {
  @Environment(AppModel.self) private var app
  let directory: CodeDirectory
  let path: String
  @State private var file = Resource<Contents>()
  @State private var head: String?
  @State private var showsChanges = false
  @State private var editing = false
  @State private var draft = ""
  @State private var saving = false
  @State private var saved = 0
  @FocusState private var typing: Bool

  var body: some View {
    Group {
      if editing {
        editor
      } else {
        reader
      }
    }
    .screenBackground()
    .navigationTitle(path.split(separator: "/").last.map(String.init) ?? path)
    .navigationBarTitleDisplayMode(.inline)
    .navigationBarBackButtonHidden(editing)
    .toolbar { toolbar }
    .sensoryFeedback(.success, trigger: saved)
    .overlay {
      if file.value != nil, text == nil {
        ContentUnavailableView(
          "Can't show this file", systemImage: "doc.questionmark", description: Text("It's too large or not text."))
      } else {
        ResourceStatus(resource: file, failure: "Can't show this file", symbol: "doc.questionmark")
      }
    }
    .task { await load() }
  }

  private struct Contents {
    let text: String?
    /// A save names the copy it read, so one made over a newer copy on disk is refused rather than lost.
    let revision: String?
  }

  private var text: String? { file.value?.text }

  private var diff: [DiffLine]? {
    guard let head, let text else { return nil }

    return DiffLine.diff(from: head, to: text)
  }

  private var reader: some View {
    let lines = text?.components(separatedBy: "\n") ?? []
    let changes = showsChanges ? diff : nil

    return ScrollView([.vertical, .horizontal]) {
      LazyVStack(alignment: .leading, spacing: 0) {
        if let changes {
          ForEach(changes) { line in
            CodeLine(number: line.number, text: line.text, kind: line.kind)
          }
        } else {
          ForEach(Array(lines.enumerated()), id: \.offset) { index, line in
            CodeLine(number: index + 1, text: line, kind: .context)
          }
        }
      }
      .frame(minWidth: CodeLine.width(changes?.map(\.text) ?? lines), alignment: .leading)
      .padding(.vertical, 12)
      // The lazy stack keeps rows it already drew, so the file and its diff each get their own.
      .id(showsChanges && diff != nil)
    }
  }

  private var editor: some View {
    TextEditor(text: $draft)
      .font(.mono(14))
      .foregroundStyle(Palette.text)
      .scrollContentBackground(.hidden)
      .autocorrectionDisabled()
      .textInputAutocapitalization(.never)
      .keyboardType(.asciiCapable)
      .focused($typing)
      .padding(.horizontal, 8)
      .toolbar {
        ToolbarItemGroup(placement: .keyboard) {
          Button("Tab") { draft += "  " }
          Spacer()
          Button("Done") { typing = false }
        }
      }
      .onAppear { typing = true }
  }

  @ToolbarContentBuilder
  private var toolbar: some ToolbarContent {
    if editing {
      ToolbarItem(placement: .topBarLeading) {
        Button("Cancel") { editing = false }
      }

      ToolbarItem(placement: .topBarTrailing) {
        Menu {
          Button("Save", systemImage: "square.and.arrow.down") { save(format: false) }
          Button("Format and save", systemImage: "wand.and.stars") { save(format: true) }
        } label: {
          Label("Save", systemImage: "checkmark")
        } primaryAction: {
          save(format: false)
        }
        .buttonStyle(.glassProminent)
        .disabled(saving || draft == text)
      }
    } else {
      if diff != nil, head != text {
        ToolbarItem(placement: .principal) {
          Picker("Show", selection: $showsChanges) {
            Text("File").tag(false)
            Text("Changes").tag(true)
          }
          .segmentedTabs(showsChanges)
          .frame(width: 190)
        }
      }

      ToolbarItemGroup(placement: .topBarTrailing) {
        if let text, file.value?.revision != nil {
          Button("Edit", systemImage: "pencil") {
            draft = text
            editing = true
          }
        }

        if let text { ShareLink(item: text, preview: SharePreview(path)) }
      }
    }
  }

  private func load() async {
    await file.load(app.client) {
      let read = try await $0.codeFile(path, in: directory.path)

      return Contents(text: read.text, revision: read.revision)
    }
  }

  private func save(format: Bool) {
    let body = CodeFileSave(
      folder: directory.path, path: path, text: draft, revision: file.value?.revision, format: format)

    saving = true

    Task {
      defer { saving = false }

      guard
        let written = await app.attempt(
          "Couldn't save \(path)", { try await $0.save(body) })
      else { return }

      file.set(Contents(text: written.text ?? draft, revision: written.revision))

      if head == nil, let client = app.client,
        let read = try? await client.codeHead(path, in: directory.path)
      {
        head = read.text ?? ""
      }

      editing = false
      saved += 1
    }
  }
}

struct CodeLine: View {
  let number: Int?
  let text: String
  let kind: PatchFile.Line.Kind
  var highlighted: AttributedString?

  private static let numberWidth: CGFloat = 38
  private static let markerWidth: CGFloat = 10
  private static let spacing: CGFloat = 10
  private static let trailing: CGFloat = 16

  // oxlint-disable-next-line visor/comments
  // A lazy stack is only as wide as the rows it has drawn, so it's sized to the widest line up front.
  static func width(_ lines: [String]) -> CGFloat {
    let face = UIFont(name: Fonts.monoFace, size: 13) ?? .monospacedSystemFont(ofSize: 13, weight: .regular)
    // oxlint-disable-next-line visor/comments
    // Scaled as SwiftUI scales a custom font.
    let font = UIFontMetrics(forTextStyle: .body).scaledFont(for: face)
    let widest = lines.sorted { $0.count > $1.count }.prefix(20).map { line in
      (line.replacingOccurrences(of: "\t", with: "        ") as NSString).size(withAttributes: [.font: font]).width
    }

    return numberWidth + markerWidth + spacing * 2 + trailing + (widest.max() ?? 0).rounded(.up)
  }

  var body: some View {
    HStack(alignment: .top, spacing: Self.spacing) {
      Text(number.map(String.init) ?? "").frame(width: Self.numberWidth, alignment: .trailing)
        .foregroundStyle(Palette.dim)
      Text(marker).frame(width: Self.markerWidth).foregroundStyle(tint)
      Text(highlighted.flatMap { $0.characters.isEmpty ? nil : $0 } ?? AttributedString(text.isEmpty ? " " : text))
        .foregroundStyle(kind == .removed ? Palette.muted : Palette.text)
        .opacity(kind == .removed && highlighted != nil ? 0.7 : 1)
        .fixedSize(horizontal: true, vertical: false)
        .textSelection(.enabled)
    }
    .font(.mono(13))
    .padding(.trailing, Self.trailing)
    .padding(.vertical, 1)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(tint.opacity(0.13))
  }

  private var marker: String {
    switch kind {
    case .context, .note: ""
    case .added: "+"
    case .removed: "-"
    }
  }

  private var tint: Color {
    switch kind {
    case .context, .note: .clear
    case .added: Palette.green
    case .removed: Palette.red
    }
  }
}

/// Icons come from `file-icons.json`, which `tooling/ios/ios-icons.ts` writes.
struct FileTypeIcon: View {
  let path: String
  var size: CGFloat = 18

  var body: some View {
    let token = Self.token(path)

    Image("FileType-\(token)")
      .resizable()
      .renderingMode(.template)
      .scaledToFit()
      .frame(width: size, height: size)
      .foregroundStyle(Self.color(token))
      .accessibilityHidden(true)
  }

  private struct Table: Decodable {
    let names: [String: String]
    let extensions: [String: String]
    let colors: [String: String]
  }

  private static let table: Table? = Bundle.main.url(forResource: "file-icons", withExtension: "json")
    .flatMap { try? Data(contentsOf: $0) }
    .flatMap { try? JSONDecoder().decode(Table.self, from: $0) }

  static func token(_ path: String) -> String {
    let name = (path as NSString).lastPathComponent.lowercased()

    if let token = table?.names[name] { return token }

    let parts = name.split(separator: ".", omittingEmptySubsequences: false).dropFirst()

    for start in parts.indices {
      if let token = table?.extensions[parts[start...].joined(separator: ".")] { return token }
    }

    return "default"
  }

  static func color(_ token: String) -> Color { table?.colors[token].map(Palette.named) ?? Palette.muted }
}

enum FileIcon {
  static func tint(_ status: String?, base: Color = Palette.dim) -> Color {
    switch status {
    case "modified", "renamed": Palette.yellow
    case "untracked", "added": Palette.green
    case "deleted", "conflicted": Palette.red
    default: base
    }
  }

  static func letter(_ status: String) -> String {
    switch status {
    case "modified": "M"
    case "untracked": "U"
    case "added": "A"
    case "deleted": "D"
    case "renamed": "R"
    case "conflicted": "!"
    default: String(status.prefix(1)).uppercased()
    }
  }
}
