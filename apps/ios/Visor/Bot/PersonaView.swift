import SwiftUI
import VisorKit

/// The persona and the bot's two memory files, as the web app's Bot pages show them.
struct PersonaView: View {
  @Environment(AppModel.self) private var app
  @State private var files: MemoryFiles?
  @State private var failure: String?

  var body: some View {
    List {
      Section {
        // Only once read, so an editor never opens on a file it hasn't seen and saves it empty.
        if let files {
          ForEach(MemoryFiles.File.allCases) { file in
            NavigationLink {
              MemoryFileEditor(file: file, files: $files, text: files.text(file))
            } label: {
              row(file, files: files)
            }
          }
        } else if failure == nil {
          GhostRows(label: "Loading the persona", count: MemoryFiles.File.allCases.count)
        }
      } footer: {
        Text(
          "Who Visor is, and what it remembers, in every chat without a project, on Discord and in crons. Project and ticket work never sees them."
        )
      }
      .listRowBackground(Palette.panel)
    }
    .scrollContentBackground(.hidden)
    .screenBackground()
    .navigationTitle("Persona")
    .overlay { if files == nil { BotFailure(failure: failure) } }
    .task { await load() }
    .refreshable { await load() }
  }

  private func row(_ file: MemoryFiles.File, files: MemoryFiles) -> some View {
    VStack(alignment: .leading, spacing: 3) {
      HStack {
        Text(file.title)
        Spacer()
        Text(file.fileName).font(.mono(12)).foregroundStyle(Palette.dim)
      }

      Text(preview(files.text(file))).font(.footnote).foregroundStyle(Palette.muted).lineLimit(2)
    }
  }

  private func preview(_ text: String) -> String {
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)

    return trimmed.isEmpty ? "Empty" : trimmed
  }

  private func load() async {
    guard let client = app.client else { return }

    do {
      files = try await client.get("/api/memory", as: MemoryFiles.self)
      failure = nil
    } catch {
      failure = error.localizedDescription
    }
  }
}

/// One file in a text editor, saved on its own so the others keep what Visor wrote since.
struct MemoryFileEditor: View {
  @Environment(AppModel.self) private var app
  let file: MemoryFiles.File
  @Binding var files: MemoryFiles?
  @State private var text: String
  @State private var saving = false

  init(file: MemoryFiles.File, files: Binding<MemoryFiles?>, text: String) {
    self.file = file
    _files = files
    _text = State(initialValue: text)
  }

  var body: some View {
    TextEditor(text: $text)
      .font(.body)
      .scrollContentBackground(.hidden)
      .padding(10)
      .panel()
      .overlay(alignment: .topLeading) {
        if text.isEmpty {
          Text(file.placeholder).foregroundStyle(Palette.dim).padding(.horizontal, 15).padding(.vertical, 18)
            .allowsHitTesting(false)
        }
      }
      .padding(.horizontal, 16)
      .padding(.top, 8)
      .screenBackground()
      .navigationTitle(file.title)
      .navigationBarTitleDisplayMode(.inline)
      .disabled(saving)
      .safeAreaInset(edge: .bottom) { footer }
  }

  private var saved: String { files?.text(file) ?? "" }
  private var limit: Int? { files?.limit(file) }
  private var tooLong: Bool { limit.map { text.utf16.count > $0 } ?? false }

  @ViewBuilder private var footer: some View {
    VStack(spacing: 8) {
      Text(count).font(.footnote).foregroundStyle(tooLong ? Palette.red : Palette.dim)

      if text != saved {
        SaveBar(count: 1, canSave: !tooLong && !saving, discard: { text = saved }, save: save)
      }
    }
    .padding(.bottom, 6)
  }

  private var count: String {
    let typed = text.utf16.count.formatted()

    return limit.map { "\(typed) of \($0.formatted()) characters" } ?? "\(typed) characters"
  }

  private func save() async {
    guard let client = app.client else { return }

    saving = true
    defer { saving = false }

    await app.attempt("Couldn't save \(file.fileName)") { _ in
      let answer: MemoryFiles = try await client.post("/api/memory", [file.rawValue: text])

      files = answer
      text = answer.text(file)
    }
  }
}

extension MemoryFiles.File {
  var title: String {
    switch self {
    case .soul: "Persona"
    case .memory: "Memory"
    case .user: "About you"
    }
  }

  var fileName: String {
    switch self {
    case .soul: "SOUL.md"
    case .memory: "MEMORY.md"
    case .user: "USER.md"
    }
  }

  var placeholder: String {
    switch self {
    case .soul: "How Visor talks, what it cares about, and how it treats you."
    case .memory: "What Visor has learned, one entry per paragraph."
    case .user: "What Visor knows about you, one entry per paragraph."
    }
  }
}
