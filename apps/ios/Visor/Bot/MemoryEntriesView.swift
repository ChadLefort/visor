import SwiftUI
import VisorKit

struct MemoryEntriesView: View {
  @Environment(AppModel.self) private var app
  let id: String
  let overview: Resource<MemoryOverview>
  @State private var flaggedOnly = false
  @State private var editing: EntryEdit?
  @State private var removing: MemoryEntry?
  @State private var busy = false

  var body: some View {
    List {
      if let memory = overview.value?.memory(id) {
        Section {
          Toggle("On", isOn: Binding(get: { memory.enabled }, set: { turn(memory, $0) }))
        } footer: {
          Text(
            readers(memory)
              + (overview.value?.enabled == false ? " Memory is off, so nothing reads or saves this." : ""))
        }
        .listRowBackground(Palette.panel)

        entries(memory)
      } else {
        ContentUnavailableView("This memory is gone", systemImage: "brain")
      }
    }
    .listScreen()
    .pageTitle(overview.value?.memory(id)?.name ?? "Memory")
    .refreshable { await overview.read(app.client) }
    .sheet(item: $editing) { MemoryEntryEditor(edit: $0, memory: id, overview: overview) }
  }

  @ViewBuilder private func entries(_ memory: MemorySummary) -> some View {
    let flagged = memory.entries.filter(\.flagged).count

    Section {
      if flagged > 0 {
        Picker("Show entries", selection: $flaggedOnly) {
          Text("All \(memory.entries.count)").tag(false)
          Text("Flagged \(flagged)").tag(true)
        }
        .pickerStyle(.segmented)
        .listRowBackground(Color.clear)
        .listRowInsets(EdgeInsets())
      }

      if memory.entries.isEmpty {
        Text("Nothing saved yet. Visor adds entries as it learns, and you can add your own.")
          .foregroundStyle(Palette.muted)
      }

      ForEach(memory.shown(flaggedOnly: flaggedOnly && flagged > 0)) { entry in
        MemoryEntryRow(entry: entry) {
          act("Couldn't keep the entry") { try await $0.keepMemoryEntry(in: id, entry: entry.text) }
        } edit: {
          editing = EntryEdit(entry: entry.text)
        }
        .iconSwipeActions {
          Button("Remove", systemImage: "trash", role: .destructive) { removing = entry }.swipe(.destroy)
        }
        .swipeRowBackground(row: entry.id, of: memory.shown(flaggedOnly: flaggedOnly && flagged > 0).map(\.id))
        .confirmationDialog("Remove this entry?", isPresented: $removing.presents(entry), titleVisibility: .visible) {
          Button("Remove", role: .destructive) {
            act("Couldn't remove the entry") { try await $0.changeMemoryEntry(in: id, entry: entry.text, to: nil) }
          }
        } message: {
          Text(entry.text)
        }
      }

      Button("Add entry", systemImage: "plus") { editing = EntryEdit(entry: nil) }
    }
    .disabled(busy)
    .listRowBackground(Palette.panel)
  }

  private func readers(_ memory: MemorySummary) -> String {
    switch memory.kind {
    case .project: "Read by every chat, ticket and local task in \(memory.id) and its worktrees."
    case .projects: "Read by every project's chats, tickets and local tasks."
    case .bot, .other: "Read by chats without a project."
    }
  }

  private func turn(_ memory: MemorySummary, _ on: Bool) {
    act("Couldn't turn \(memory.name) \(on ? "on" : "off")") { try await $0.turnMemory(memory.id, on: on) }
  }

  private func act(_ what: String, _ action: @escaping (VisorClient) async throws -> MemoryOverview) {
    busy = true

    Task {
      defer { busy = false }

      await overview.change(app, what, action)
    }
  }
}

private struct EntryEdit: Identifiable {
  let entry: String?

  var id: String { entry ?? "" }
}

private struct MemoryEntryRow: View {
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
        if entry.flagged { Button("Keep", action: keep).buttonStyle(.glassProminent) }
        Button("Edit", action: edit).buttonStyle(.glass)
      }
      .font(.subheadline.weight(.semibold))
    }
    .padding(.vertical, 4)
  }

  private var status: some View {
    Group {
      if entry.flagged {
        Text("\(Text(entry.verdict == .outdated ? "Outdated." : "Repeated.").bold()) \(entry.reason ?? "")")
      } else if entry.kept == true {
        Text("Kept by you")
      } else if entry.verdict == .current {
        Text("\(Image(systemName: "checkmark")) Still true")
      } else if entry.verdict == .unknown {
        Text("Can't tell from the code. Left as it is.")
      }
    }
    .font(.footnote)
    .foregroundStyle(entry.flagged ? Palette.yellow : Palette.muted)
  }
}

private struct MemoryEntryEditor: View {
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
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
          ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } }
          ToolbarItem(placement: .topBarTrailing) {
            Button("Save", systemImage: "checkmark") { Task { await save() } }
              .buttonStyle(.glassProminent)
              .disabled(saving || cleaned.isEmpty || cleaned == edit.entry)
          }
        }
    }
    .presentationDetents([.medium, .large])
  }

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
