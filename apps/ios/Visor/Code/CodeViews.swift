import SwiftUI
import VisorKit

/// The folders Visor can show the files of, as the web's Code view lists them: projects, repositories
/// and each ticket's worktree.
struct CodeView: View {
  @Environment(AppModel.self) private var app
  @State private var folders: [CodeFolder]?

  var body: some View {
    List {
      ForEach(folders ?? []) { folder in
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
      if folders == nil {
        ProgressView()
      } else if folders?.isEmpty == true {
        ContentUnavailableView(
          "No folders", systemImage: "folder", description: Text("Add a project in Visor to see its files here."))
      }
    }
    .task { folders = (try? await app.client?.get("/api/code/folders", as: [CodeFolder].self)) ?? [] }
  }
}

/// A folder's files, what changed first, then each directory's, tinted by their git state.
struct FolderView: View {
  @Environment(AppModel.self) private var app
  let folder: CodeFolder
  @State private var tree: CodeTree?
  @State private var query = ""

  var body: some View {
    let files = (tree?.files ?? []).filter { query.isEmpty || $0.path.localizedStandardContains(query) }
    let changed = files.filter { $0.status != nil }
    let directories = Dictionary(grouping: files.filter { $0.status == nil }, by: \.directory)

    List {
      if !changed.isEmpty {
        Section("Changes") {
          ForEach(changed) { row($0, showPath: true) }
        }
        .listRowBackground(Palette.panel)
      }

      ForEach(directories.keys.sorted(), id: \.self) { directory in
        Section(directory.isEmpty ? folder.name : directory) {
          ForEach(directories[directory] ?? []) { row($0, showPath: false) }
        }
        .listRowBackground(Palette.panel)
      }
    }
    .scrollContentBackground(.hidden)
    .background(Palette.bg)
    .navigationTitle(folder.name)
    .navigationBarTitleDisplayMode(.inline)
    .searchable(text: $query, prompt: "Files")
    .overlay { if tree == nil { ProgressView() } }
    .task { await load() }
    .refreshable { await load() }
  }

  private func row(_ entry: CodeTree.Entry, showPath: Bool) -> some View {
    NavigationLink(value: Route.editor(folder, entry.path)) {
      HStack(spacing: 10) {
        FileTypeIcon(path: entry.name).frame(width: 22)

        VStack(alignment: .leading, spacing: 1) {
          Text(entry.name).font(.mono(14)).foregroundStyle(FileIcon.tint(entry.status, base: Palette.text)).lineLimit(1)
          if showPath, !entry.directory.isEmpty {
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

  private func load() async {
    let folderQuery = folder.path.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? folder.path

    tree = try? await app.client?.get("/api/code/tree?folder=\(folderQuery)", as: CodeTree.self)
  }
}

/// A file's text in JetBrains Mono with line numbers, its diff against HEAD when it changed, and an
/// editor that saves back to Visor, refused when the file changed on disk meanwhile.
struct FileView: View {
  @Environment(AppModel.self) private var app
  let folder: CodeFolder
  let path: String
  let status: String?
  @State private var text: String?
  @State private var revision: String?
  @State private var head: String?
  @State private var showsChanges = false
  @State private var problem: String?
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
    .background(Palette.bg)
    .navigationTitle(path.split(separator: "/").last.map(String.init) ?? path)
    .navigationBarTitleDisplayMode(.inline)
    .navigationBarBackButtonHidden(editing)
    .toolbar { toolbar }
    .sensoryFeedback(.success, trigger: saved)
    .overlay {
      if let problem, text == nil {
        ContentUnavailableView("Can't show this file", systemImage: "doc.questionmark", description: Text(problem))
      } else if text == nil {
        ProgressView()
      }
    }
    .task { await load() }
  }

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
            CodeLine(number: index + 1, text: line, kind: .kept)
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
        Button("Cancel") {
          editing = false
          problem = nil
        }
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
        if text != nil, revision != nil {
          Button("Edit", systemImage: "pencil") {
            draft = text ?? ""
            editing = true
          }
        }

        if let text { ShareLink(item: text, preview: SharePreview(path)) }
      }
    }
  }

  private var query: String { "folder=\(encode(folder.path))&path=\(encode(path))" }

  private func load() async {
    guard let client = app.client else { return }

    do {
      let file = try await client.get("/api/code/file?\(query)", as: CodeFile.self)

      guard let now = file.text else {
        problem = "It's too large or not text."

        return
      }

      text = now
      revision = file.revision

      if status != nil, let read = try? await client.get("/api/code/head?\(query)", as: CodeHead.self) {
        head = read.text ?? ""
        showsChanges = true
      }
    } catch {
      problem = error.localizedDescription
    }
  }

  private func save(format: Bool) {
    guard let client = app.client else { return }

    saving = true

    Task {
      defer { saving = false }

      nonisolated struct Save: Encodable {
        let folder: String
        let path: String
        let text: String
        let revision: String?
        let format: Bool
      }

      do {
        let file: CodeFile = try await client.post(
          "/api/code/file", Save(folder: folder.path, path: path, text: draft, revision: revision, format: format))

        text = file.text ?? draft
        revision = file.revision

        if head == nil, let read = try? await client.get("/api/code/head?\(query)", as: CodeHead.self) {
          head = read.text ?? ""
        }

        editing = false
        saved += 1
      } catch {
        app.failure = error.localizedDescription
      }
    }
  }

  private func encode(_ value: String) -> String {
    value.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? value
  }
}

/// One line of code: its number in the gutter, its text in Visor's syntax colors once they're read,
/// and a wash of green or red when the diff changed it.
struct CodeLine: View {
  let number: Int?
  let text: String
  let kind: DiffLine.Kind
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
    .background(kind == .kept ? Color.clear : tint.opacity(0.13))
  }

  private var marker: String {
    switch kind {
    case .kept: ""
    case .added: "+"
    case .removed: "-"
    }
  }

  private var tint: Color {
    switch kind {
    case .kept: .clear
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
