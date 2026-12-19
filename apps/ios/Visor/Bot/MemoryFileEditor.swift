import SwiftUI
import VisorKit

struct MemoryFileEditor: View {
  @Environment(AppModel.self) private var app
  let file: MemoryFiles.File
  let files: Resource<MemoryFiles>
  @State private var text: String
  @State private var saving = false

  init(file: MemoryFiles.File, files: Resource<MemoryFiles>, text: String) {
    self.file = file
    self.files = files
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
      .inlineBarTitle()
      .disabled(saving)
      .pinnedBar(.bottom, inset: false) { footer }
  }

  private var saved: String { files.value?.text(file) ?? "" }
  private var limit: Int? { files.value?.limit(file) }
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
    saving = true
    defer { saving = false }

    await app.attempt("Couldn't save \(file.fileName)") {
      let answer = try await $0.save(file, text)

      files.set(answer)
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
