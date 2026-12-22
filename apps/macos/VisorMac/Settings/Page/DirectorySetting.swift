import SwiftUI
import VisorKit

struct DirectorySetting: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  let key: SettingKey
  let title: String
  var prompt = ""
  var isRequired = false
  var onSaved: () async -> Void = {}
  @State private var typed = ""

  private var saved: String { store.value(key)?.string ?? "" }

  var body: some View {
    SettingsField(title: title) {
      TextField(title, text: $typed, prompt: Text(verbatim: prompt)).onSubmit { Task { await save() } }
    }
    .onChange(of: saved, initial: true) { typed = $1 }
  }

  private func save() async {
    let path = typed.trimmingCharacters(in: .whitespaces)

    guard path != saved else { return }

    if path.isEmpty, isRequired {
      typed = saved

      return
    }

    await store.save(app.queries, now: path.isEmpty ? [:] : [key: .string(path)], remove: path.isEmpty ? [key] : [])
    await onSaved()
  }
}
