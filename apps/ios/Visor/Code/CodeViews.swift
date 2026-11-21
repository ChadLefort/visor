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
    .scrollContentBackground(.hidden)
    .background(Palette.bg)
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
    .task { await folders.load(app.client) { try await $0.get("/api/code/folders", as: [CodeFolder].self) } }
  }
}

/// A folder's files: what changed first, then the tree as the web draws it, its folders opening and
/// closing in place, each left as it was for the next visit.
struct FolderView: View {
  @Environment(AppModel.self) private var app
  let folder: CodeFolder
  @State private var tree = Resource<CodeTree>()
  @State private var layout: FileTree?
  @State private var open: Set<String> = []
  @State private var closedInSearch: Set<String> = []
  @State private var query = ""
  @Environment(\.dynamicTypeSize) private var typeSize
  @ScaledMetric(relativeTo: .body) private var chevron = 14
  @ScaledMetric(relativeTo: .body) private var icon = 22

  var body: some View {
    let search = FileTree.normalize(query)
    let rows = layout?.rows(open: open, query: query, closedInSearch: closedInSearch) ?? []
    let changed = (tree.value?.files ?? []).filter {
      $0.status != nil && (search.isEmpty || $0.path.lowercased().contains(search))
    }

    List {
      if !changed.isEmpty {
        Section("Changes") {
          ForEach(changed) { changeRow($0) }
        }
        .listRowBackground(Palette.panel)
      }

      if !rows.isEmpty {
        Section("Files") {
          ForEach(rows) { row in
            if row.kind == .folder { folderRow(row, searching: !search.isEmpty) } else { fileRow(row) }
          }
        }
        .listRowBackground(Palette.panel)
      }
    }
    .scrollContentBackground(.hidden)
    .background(Palette.bg)
    .navigationTitle(folder.name)
    .navigationBarTitleDisplayMode(.inline)
    .searchable(text: $query, prompt: "Files")
    .onChange(of: query) { closedInSearch = [] }
    .toolbar {
      ToolbarItem(placement: .topBarTrailing) {
        Button("Collapse all", systemImage: "rectangle.compress.vertical") { remember([]) }
          .disabled(open.isEmpty || !search.isEmpty)
      }
    }
    .overlay {
      if layout != nil, !search.isEmpty, rows.isEmpty, changed.isEmpty {
        ContentUnavailableView.search(text: query)
      } else {
        ResourceStatus(resource: tree, failure: "Can't read \(folder.name)")
      }
    }
    .task {
      open = OpenFolders.read(folder.path)
      await load()
    }
    .refreshable { await load() }
  }

  // A tap opens or closes it. During a search that only lasts until the search changes.
  private func folderRow(_ row: FileTree.Row, searching: Bool) -> some View {
    Button {
      withAnimation(.snappy(duration: 0.2)) {
        if searching {
          closedInSearch.formSymmetricDifference([row.path])
        } else {
          remember(open.symmetricDifference([row.path]))
        }
      }
    } label: {
      HStack(spacing: 6) {
        Image(systemName: "chevron.right")
          .font(.system(size: columns.chevron * 0.85, weight: .semibold))
          .foregroundStyle(Palette.dim)
          .rotationEffect(.degrees(row.isOpen ? 90 : 0))
          .frame(width: columns.chevron)

        // As big as a file's icon, so names line up.
        Image(systemName: row.isOpen ? "folder.fill" : "folder")
          .resizable()
          .scaledToFit()
          .foregroundStyle(Palette.muted)
          .frame(width: 18, height: 18)
          .frame(width: columns.icon)

        Text(row.name).font(.mono(14)).foregroundStyle(Palette.text).lineLimit(lines).truncationMode(.middle)

        Spacer(minLength: 8)

        if row.holdsChanges {
          Circle().fill(Palette.yellow).frame(width: 7, height: 7).accessibilityHidden(true)
        }
      }
      .padding(.leading, depth(row))
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(row.holdsChanges ? "\(row.name), folder, changed inside" : "\(row.name), folder")
    .accessibilityValue(row.isOpen ? "Expanded" : "Collapsed")
    .accessibilityIdentifier("folder:\(row.path)")
  }

  private func fileRow(_ row: FileTree.Row) -> some View {
    NavigationLink(value: Route.editor(folder, row.path)) {
      HStack(spacing: 6) {
        Color.clear.frame(width: columns.chevron, height: 1)

        FileTypeIcon(path: row.name).frame(width: columns.icon)

        Text(row.name).font(.mono(14)).foregroundStyle(FileIcon.tint(row.status, base: Palette.text))
          .lineLimit(lines).truncationMode(.middle)

        Spacer(minLength: 8)

        if let status = row.status {
          Text(FileIcon.letter(status)).font(.mono(12, weight: .bold)).foregroundStyle(FileIcon.tint(status))
        }
      }
      .padding(.leading, depth(row))
    }
    .accessibilityIdentifier("file:\(row.path)")
  }

  private func changeRow(_ entry: CodeTree.Entry) -> some View {
    NavigationLink(value: Route.editor(folder, entry.path)) {
      HStack(spacing: 10) {
        FileTypeIcon(path: entry.name).frame(width: columns.icon)

        VStack(alignment: .leading, spacing: 1) {
          Text(entry.name).font(.mono(14)).foregroundStyle(FileIcon.tint(entry.status, base: Palette.text)).lineLimit(1)
          if !entry.directory.isEmpty {
            Text(entry.directory).font(.caption).foregroundStyle(Palette.dim).lineLimit(1)
          }
        }

        Spacer(minLength: 8)

        if let status = entry.status {
          Text(FileIcon.letter(status)).font(.mono(12, weight: .bold)).foregroundStyle(FileIcon.tint(status))
        }
      }
    }
  }

  // The chevron and icon grow with the text only so far, and each level steps in the same small
  // amount at every size, stopping after eight, so a deep name still fits on a phone.
  private var columns: (chevron: CGFloat, icon: CGFloat) { (min(chevron, 22), min(icon, 30)) }

  private var lines: Int { typeSize.isAccessibilitySize ? 3 : 1 }

  private func depth(_ row: FileTree.Row) -> CGFloat { CGFloat(min(row.depth, 8)) * 12 }

  private func remember(_ folders: Set<String>) {
    open = folders
    OpenFolders.keep(folders, for: folder.path)
  }

  private func load() async {
    await tree.load(app.client) {
      try await $0.get(VisorClient.path("/api/code/tree", ["folder": folder.path]), as: CodeTree.self)
    }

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

  // The file as text to change, in the code face, with nothing the keyboard would "fix".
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
      let read = try await $0.get(
        VisorClient.path("/api/code/file", ["folder": folder.path, "path": path]), as: CodeFile.self)

      return Contents(text: read.text, revision: read.revision)
    }
  }

  private func save(format: Bool) {
    nonisolated struct Save: Encodable {
      let folder: String
      let path: String
      let text: String
      let revision: String?
      let format: Bool
    }

    let body = Save(folder: folder.path, path: path, text: draft, revision: file.value?.revision, format: format)

    saving = true

    Task {
      defer { saving = false }

      guard
        let written = await app.attempt(
          "Couldn't save \(path)", { try await $0.post("/api/code/file", body, as: CodeFile.self) })
      else { return }

      file.set(Contents(text: written.text ?? draft, revision: written.revision))

      // Changes is an extra once saved; without HEAD the file shows as it is.
      if head == nil, let client = app.client,
        let read = try? await client.get(
          VisorClient.path("/api/code/head", ["folder": folder.path, "path": path]), as: CodeHead.self)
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

  static func color(_ token: String) -> Color {
    switch table?.colors[token] {
    case "blue": Palette.blue
    case "orange": Palette.orange
    case "yellow": Palette.yellow
    case "green": Palette.green
    case "cyan": Palette.cyan
    case "purple": Palette.purple
    case "red": Palette.red
    default: Palette.muted
    }
  }
}

/// Colours and letters for a file's git state, as the web's tree shows them.
enum FileIcon {
  static func tint(_ status: String?, base: Color = Palette.dim) -> Color {
    switch status {
    case "modified", "renamed": Palette.yellow
    case "untracked", "added": Palette.green
    case "deleted": Palette.red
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
    default: String(status.prefix(1)).uppercased()
    }
  }
}
