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
      .navigationBarBackButtonHidden(changed)
      .toolbar {
        if changed {
          ToolbarItem(placement: .topBarLeading) {
            DiscardButton(changed: true) { Label("Back", systemImage: "chevron.backward") }
              .tint(Palette.text)
          }
        }
      }
      .disabled(saving)
      .pinnedBar(.bottom, inset: false) { footer }
  }

  private var saved: String { files.value?.text(file) ?? "" }
  private var changed: Bool { text != saved }
  private var limit: Int? { files.value?.limit(file) }
  private var tooLong: Bool { limit.map { text.utf16.count > $0 } ?? false }

  @ViewBuilder private var footer: some View {
    VStack(spacing: 8) {
      Text(count).font(.footnote).foregroundStyle(tooLong ? Palette.red : Palette.dim)

      if changed {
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
