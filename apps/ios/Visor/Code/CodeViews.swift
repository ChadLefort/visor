import SwiftUI
import VisorKit

/// The folders Visor can show the files of, as the web's Code view lists them: projects, repositories
/// and each ticket's worktree.
struct CodeView: View {
  @Environment(AppModel.self) private var app
  @State private var folders = Resource<[CodeFolder]>()

  var body: some View {
    List {
      ForEach(folders.value ?? []) { folder in
        NavigationLink(value: Route.folder(folder)) {
          HStack(spacing: 12) {
            TintedIcon(
              symbol: folder.detail?.hasPrefix("Worktree") == true ? "arrow.triangle.branch" : "folder",
              tint: Palette.orange)

            VStack(alignment: .leading, spacing: 1) {
              Text(folder.name).font(.mono(15)).foregroundStyle(Palette.text).lineLimit(1)
              if let detail = folder.detail { Text(detail).font(.caption).foregroundStyle(Palette.dim) }
            }
          }
        }
      }
      .listRowBackground(Palette.panel)
    }
    .listScreen()
    .navigationTitle("Code")
    .toolbarTitleDisplayMode(.large)
    .paletteButton()
    .overlay {
      if folders.value?.isEmpty == true {
        ContentUnavailableView(
          "No folders", systemImage: "folder", description: Text("Add a project in Visor to see its files here."))
      } else {
        ResourceStatus(resource: folders, failure: "Can't read the folders")
      }
    }
    .task { await folders.load(app.client) { try await $0.codeFolders() } }
  }
}

/// A folder's files as the web's tree draws them, its folders opening and closing in place, each left
/// as it was for the next visit, beside its Git changes and history.
struct FolderView: View {
  @Environment(AppModel.self) private var app
  let folder: CodeFolder
  @State private var mode = GitMode.files
  @State private var git: GitModel

  init(folder: CodeFolder) {
    self.folder = folder
    _git = State(initialValue: GitModel(target: .folder(folder.path)))
  }

  var body: some View {
    Group {
      switch mode {
      case .files: FolderFiles(folder: folder)
      case .changes: GitChangesList(git: git, client: app.client) { git.opening = .file($0.path, staged: $1) }
      case .history: GitHistoryList(git: git, client: app.client) { git.opening = .commit($0) }
      }
    }
    .navigationTitle(folder.name)
    .navigationSubtitle(folder.detail ?? "")
    .navigationBarTitleDisplayMode(.inline)
    .safeAreaInset(edge: .top) { GitModePicker(mode: $mode, modes: GitMode.allCases, git: git) }
    .safeAreaInset(edge: .bottom) {
      if mode == .changes {
        GitActionBar {
          Button("Ask Visor to commit", systemImage: "sparkles") { Task { await git.askVisor(.commit, app.client) } }
            .buttonStyle(.glassProminent)
            .disabled(git.status.value.map { $0.staged.isEmpty && $0.unstaged.isEmpty } ?? true)
        }
      }
    }
    .toolbar {
      if mode != .files { ToolbarItem(placement: .topBarTrailing) { GitMenu(git: git, client: app.client) } }
    }
    .gitPrompts(git, client: app.client, isActive: git.opening == nil)
    .gitDestinations(git, client: app.client)
    .navigationDestination(item: Binding(get: { git.asked }, set: { git.asked = $0 })) { ConversationView(key: $0) }
    .task { await git.refresh(app.client) }
  }
}

/// A folder's files: the tree, searchable, with Collapse all.
private struct FolderFiles: View {
  @Environment(AppModel.self) private var app
  let folder: CodeFolder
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
    .searchable(text: $browsing.query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Files")
    .onChange(of: browsing.open) { OpenFolders.keep(browsing.open, for: folder.path) }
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
        ResourceStatus(resource: tree, failure: "Can't read \(folder.name)")
      }
    }
    .task {
      browsing.open = OpenFolders.read(folder.path)
      await load()
    }
    .refreshable { await load() }
  }

  private func fileRow(_ row: FileTree.Row) -> some View {
    NavigationLink(value: Route.editor(folder, row.path)) {
      FileTreeLabel(row: row) {
        if let status = row.status {
          Text(FileIcon.letter(status)).font(.mono(12, weight: .bold)).foregroundStyle(FileIcon.tint(status))
        }
      }
    }
    .accessibilityIdentifier("file:\(row.path)")
  }

  private func load() async {
    await tree.load(app.client) { try await $0.codeTree(folder.path) }

    guard let read = tree.value else { return }

    layout = await Task.detached { FileTree(read) }.value
  }
}

/// The folders left open in each Code folder's tree, kept on this iPhone across launches for the
/// folders visited last.
enum OpenFolders {
  private struct Kept: Codable {
    let folder: String
    let open: [String]
  }

  private static let limit = 30

  private static var kept: [Kept] {
    UserDefaults.standard.data(forKey: AppPreferences.openFolders)
      .flatMap { try? JSONDecoder().decode([Kept].self, from: $0) } ?? []
  }

  static func read(_ folder: String) -> Set<String> {
    Set(kept.first { $0.folder == folder }?.open ?? [])
  }

  static func keep(_ open: Set<String>, for folder: String) {
    let others = kept.filter { $0.folder != folder }
    let next = (open.isEmpty ? others : [Kept(folder: folder, open: open.sorted())] + others).prefix(limit)

    UserDefaults.standard.set(try? JSONEncoder().encode(Array(next)), forKey: AppPreferences.openFolders)
  }
}

/// A file's text in JetBrains Mono with line numbers, and an editor that saves back to Visor, refused
/// when the file changed on disk meanwhile. Once saved, it shows its changes against HEAD too.
struct FileView: View {
  @Environment(AppModel.self) private var app
  let folder: CodeFolder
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
    /// What a save names, so one made over a newer copy on disk is refused rather than lost.
    let revision: String?
  }

  private var text: String? { file.value?.text }

  private var diff: [DiffLine]? {
    guard let head, let text else { return nil }

    return DiffLine.diff(from: head, to: text)
  }

  private var reader: some View {
    ScrollView([.vertical, .horizontal]) {
      LazyVStack(alignment: .leading, spacing: 0) {
        if showsChanges, let diff {
          ForEach(diff) { line in
            CodeLine(number: line.number, text: line.text, kind: line.kind)
          }
        } else if let text {
          ForEach(Array(text.components(separatedBy: "\n").enumerated()), id: \.offset) { index, line in
            CodeLine(number: index + 1, text: line, kind: .context)
          }
        }
      }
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
          .pickerStyle(.segmented)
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
      let read = try await $0.codeFile(path, in: folder.path)

      return Contents(text: read.text, revision: read.revision)
    }
  }

  private func save(format: Bool) {
    let body = CodeFileSave(
      folder: folder.path, path: path, text: draft, revision: file.value?.revision, format: format)

    saving = true

    Task {
      defer { saving = false }

      guard
        let written = await app.attempt(
          "Couldn't save \(path)", { try await $0.save(body) })
      else { return }

      file.set(Contents(text: written.text ?? draft, revision: written.revision))

      // Changes is an extra once saved; without HEAD the file shows as it is.
      if head == nil, let client = app.client,
        let read = try? await client.codeHead(path, in: folder.path)
      {
        head = read.text ?? ""
      }

      editing = false
      saved += 1
    }
  }
}

/// One line of code: its number in the gutter, its text in Visor's syntax colors once they're read,
/// and a wash of green or red when the diff changed it.
struct CodeLine: View {
  let number: Int?
  let text: String
  let kind: PatchFile.Line.Kind
  /// The text's runs from `Highlighter`; plain until then.
  var highlighted: AttributedString?

  var body: some View {
    HStack(alignment: .top, spacing: 10) {
      Text(number.map(String.init) ?? "").frame(width: 38, alignment: .trailing).foregroundStyle(Palette.dim)
      Text(marker).frame(width: 10).foregroundStyle(tint)
      Text(highlighted.flatMap { $0.characters.isEmpty ? nil : $0 } ?? AttributedString(text.isEmpty ? " " : text))
        .foregroundStyle(kind == .removed ? Palette.muted : Palette.text)
        // A removed line keeps its colors, a little faded, so the line that replaced it leads.
        .opacity(kind == .removed && highlighted != nil ? 0.7 : 1)
        .fixedSize(horizontal: true, vertical: false)
        .textSelection(.enabled)
    }
    .font(.mono(13))
    .padding(.trailing, 16)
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

/// A file's icon as the web's file tree draws it, in its color, from `file-icons.json`, which
/// `tooling/ios-icons.ts` writes with the icons.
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

  /// By its whole name first, then its extensions from the longest, like `d.ts` before `ts`.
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

/// Colours and letters for a file's git state, as the web's tree shows them.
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
