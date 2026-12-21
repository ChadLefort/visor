import SwiftUI
import VisorKit

struct PersonaFileEditor: View {
  @Environment(AppModel.self) private var app
  @Environment(\.desktopLayout) private var desktopLayout
  let file: MemoryFiles.File
  let files: Resource<MemoryFiles>
  @State private var text: String
  @State private var saving = false

  init(file: MemoryFiles.File, files: Resource<MemoryFiles>, text: String) {
    self.file = file
    self.files = files
    _text = State(initialValue: text)
  }

  private var saved: String { files.value?.text(file) ?? "" }
  private var limit: Int? { files.value?.limit(file) }
  private var tooLong: Bool { limit.map { text.utf16.count > $0 } ?? false }

  var body: some View {
    MarkdownEditor(file.placeholder, text: $text, prompt: file.placeholder, limit: limit, height: .fills)
      .frame(maxWidth: desktopLayout.pageWidth)
      .padding(.horizontal, Space.xxl)
      .padding(.top, Space.pageTop)
      .padding(.bottom, Space.xl)
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .pageTitle(file.title, subtitle: file.fileName)
      .pageTools {
        if text != saved {
          PageTool {
            HStack(spacing: Space.xs) {
              Button("Revert") { text = saved }.buttonStyle(ToolbarButtonStyle())
              Button(saving ? "Saving…" : "Save") { Task { await save() } }
                .buttonStyle(ToolbarButtonStyle(prominent: true))
                .keyboardShortcut("s", modifiers: .command)
                .disabled(saving || tooLong)
            }
          }
        }
      }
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
