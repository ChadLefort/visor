import SwiftUI
import VisorKit

struct MemoryEntryRow: View {
  let entry: MemoryEntry
  let keep: () -> Void
  let edit: () -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      if entry.flagged {
        Label("Flagged", systemImage: "exclamationmark.triangle.fill")
          .font(.caption.weight(.semibold)).foregroundStyle(Palette.yellow)
      }

      MarkdownText(text: entry.text)

      status

      HStack {
        if entry.flagged { Button("Keep", action: keep).glassButton(prominent: true) }
        Button("Edit", action: edit).glassButton()
      }
      .font(.subheadline.weight(.semibold))
    }
    .padding(.vertical, 4)
  }

  private var status: some View {
    Group {
      if entry.flagged {
        Text(
          "\(Text(MemoryWords.shared.verdict(entry.verdict == .outdated ? .outdated : .repeated)).bold()) \(entry.reason ?? "")"
        )
      } else if entry.kept == true {
        Text(MemoryWords.shared.kept)
      } else if entry.verdict == .current {
        Text("\(Image(systemName: "checkmark")) \(MemoryWords.shared.verdict(.current))")
      } else if entry.verdict == .unknown {
        Text(MemoryWords.shared.verdict(.unknown))
      }
    }
    .font(.footnote)
    .foregroundStyle(entry.flagged ? Palette.yellow : Palette.muted)
  }
}

struct MemoryEntryEditor: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let edit: EntryEdit
  let memory: String
  let overview: Resource<MemoryOverview>
  @State private var text: String
  @State private var saving = false

  init(edit: EntryEdit, memory: String, overview: Resource<MemoryOverview>) {
    self.edit = edit
    self.memory = memory
    self.overview = overview
    _text = State(initialValue: edit.entry ?? "")
  }

  var body: some View {
    NavigationStack {
      TextEditor(text: $text)
        .scrollContentBackground(.hidden)
        .padding(10)
        .panel()
        .padding(16)
        .screenBackground()
        .disabled(saving)
        .navigationTitle(edit.entry == nil ? "New entry" : "Edit entry")
        .inlineBarTitle()
        .toolbar {
          ToolbarItem(placement: .barClose) {
            DiscardButton(changed: changed) { Label("Close", systemImage: "xmark") }
          }
          ToolbarItem(placement: .barConfirm) {
            Button("Save", systemImage: "checkmark") { Task { await save() } }
              .glassButton(prominent: true)
              .disabled(saving || cleaned.isEmpty || cleaned == edit.entry)
          }
        }
        .interactiveDismissDisabled(saving || changed)
    }
    .drawer()
  }

  private var changed: Bool { text != edit.entry ?? "" }
  private var cleaned: String { text.trimmingCharacters(in: .whitespacesAndNewlines) }

  private func save() async {
    saving = true
    defer { saving = false }

    let saved = await overview.change(app, edit.entry == nil ? "Couldn't add the entry" : "Couldn't save the entry") {
      try await $0.changeMemoryEntry(in: memory, entry: edit.entry, to: cleaned)
    }

    if saved { dismiss() }
  }
}
