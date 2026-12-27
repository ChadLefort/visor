import SwiftUI
import VisorKit

struct FileView: View {
  @Environment(AppModel.self) private var app
  let directory: CodeDirectory
  let path: String
  @State private var file = Resource<Contents>()
  @State private var head: String?
  @State private var showsChanges = false
  @State private var editing = false
  @State private var draft = ""
  @State private var draftRevision: String?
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
    .inlineBarTitle()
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
    .task {
      await load()

      if let kept = DraftStore.shared.fileDraft(for: draftKey), text != nil {
        edit(kept.text, over: kept.revision)
      }
    }
    .onChange(of: draft) { keepDraft() }
  }

  private var draftKey: String { DraftStore.fileKey(path, in: directory, on: app.client?.server.origin) }

  private func edit(_ text: String, over revision: String?) {
    draft = text
    draftRevision = revision
    editing = true
  }

  private func stopEditing() {
    editing = false
    DraftStore.shared.setFileDraft(nil, for: draftKey)
  }

  private func keepDraft() {
    guard editing else { return }

    DraftStore.shared.setFileDraft(
      draft == text ? nil : FileDraft(text: draft, revision: draftRevision), for: draftKey)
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
    .scrollEdgeFades([.vertical, .horizontal])
  }

  private var editor: some View {
    TextEditor(text: $draft)
      .font(.mono(14))
      .foregroundStyle(Palette.text)
      .scrollContentBackground(.hidden)
      .verbatimInput()
      .keyboardKeys(.asciiCapable)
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
      ToolbarItem(placement: .barLeading) {
        Button("Cancel") { stopEditing() }
      }

      ToolbarItem(placement: .barTrailing) {
        Menu {
          Button("Save", systemImage: "square.and.arrow.down") { save(format: false) }
          Button("Format and save", systemImage: "wand.and.stars") { save(format: true) }
        } label: {
          Label("Save", systemImage: "checkmark")
        } primaryAction: {
          save(format: false)
        }
        .glassButton(prominent: true)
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

      ToolbarItemGroup(placement: .barTrailing) {
        if let text, let revision = file.value?.revision {
          Button("Edit", systemImage: "pencil") { edit(text, over: revision) }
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
      folder: directory.path, path: path, text: draft, revision: draftRevision, format: format)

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

      stopEditing()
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

  // oxlint-disable-next-line visor/comments -- a SwiftUI lazy stack is only as wide as the rows it drew
  // A lazy stack is only as wide as the rows it has drawn, so it's sized to the widest line up front.
  static func width(_ lines: some Sequence<String>) -> CGFloat {
    let font = CodeFont.scaled(13)
    let widest = longest(20, of: lines).map { line in
      (line.replacingOccurrences(of: "\t", with: "        ") as NSString).size(withAttributes: [.font: font]).width
    }

    return numberWidth + markerWidth + spacing * 2 + trailing + (widest.max() ?? 0).rounded(.up)
  }

  static func longest(_ limit: Int, of lines: some Sequence<String>) -> [String] {
    var longest: [(length: Int, line: String)] = []

    for line in lines {
      let length = line.utf16.count

      if longest.count == limit {
        guard length > longest[limit - 1].length else { continue }

        longest.removeLast()
      }

      longest.insert((length, line), at: longest.firstIndex { $0.length < length } ?? longest.count)
    }

    return longest.map(\.line)
  }

  var body: some View {
    HStack(alignment: .top, spacing: Self.spacing) {
      Text(number.map(String.init) ?? "").frame(width: Self.numberWidth, alignment: .trailing)
        .foregroundStyle(Palette.dim)
      Text(marker).frame(width: Self.markerWidth).foregroundStyle(tint)
      Text(highlighted.flatMap { $0.characters.isEmpty ? nil : $0 } ?? AttributedString(text.isEmpty ? " " : text))
        .foregroundStyle(kind == .removed ? Palette.muted : Palette.text)
        .fixedSize(horizontal: true, vertical: false)
        .textSelection(.enabled)
    }
    .font(.mono(13))
    .padding(.trailing, Self.trailing)
    .padding(.vertical, 1)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(tint.opacity(PaletteKeys.phoneLineTint))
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
