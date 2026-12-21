import SwiftUI
import VisorKit

struct PersonaView: View {
  @Environment(AppModel.self) private var app
  @State private var files = Resource<MemoryFiles>()
  @State private var text = ""
  @State private var saving = false

  private var saved: String? { files.value?.text(.soul) }
  private var limit: Int? { files.value?.limit(.soul) }
  private var dirty: Bool { saved.map { $0 != text } ?? false }
  private var tooLong: Bool { limit.map { text.utf16.count > $0 } ?? false }

  var body: some View {
    SettingsList {
      Section {
        if files.value != nil {
          editor
        } else if files.loading {
          GhostRows(label: "Loading the persona", count: 3)
        }
      } header: {
        Text("Persona")
      } footer: {
        Text(
          "Who Visor is in every chat without a project, on Discord and in crons. Project and ticket work never sees it."
        )
      }
    }
    .overlay { ResourceStatus(resource: files, failure: "Couldn't load", ghosted: true) }
    .ringRefreshable { await load() }
    .task { await load() }
  }

  private var editor: some View {
    VStack(alignment: .trailing, spacing: Space.sm) {
      MarkdownEditor(
        MemoryFiles.File.soul.fileName, text: $text, prompt: MemoryFiles.File.soul.placeholder, limit: limit,
        height: .grows(min: 240, max: 640),
        defaultPreview: !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)

      HStack(spacing: Space.xs) {
        Button("Discard") { text = saved ?? "" }.buttonStyle(BoardButtonStyle())
        Button(saving ? "Saving…" : "Save persona") { Task { await save() } }
          .buttonStyle(BoardButtonStyle(prominent: true))
          .keyboardShortcut("s", modifiers: .command)
          .disabled(tooLong)
      }
      .disabled(!dirty)
    }
    .disabled(saving)
    .padding(.vertical, Space.xs)
  }

  // oxlint-disable-next-line visor/comments -- the agent rewrites SOUL.md on the server
  /// Visor can rewrite the file, so a read replaces the text unless there's something typed to lose.
  private func load() async {
    await files.load(app.client) {
      let answer = try await $0.memory()

      if !dirty { text = answer.text(.soul) }

      return answer
    }
  }

  private func save() async {
    saving = true
    defer { saving = false }

    await app.attempt("Couldn't save the persona") {
      let answer = try await $0.save(.soul, text)

      files.set(answer)
      text = answer.text(.soul)
    }
  }
}
