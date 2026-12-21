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
    ListPage {
      if let memory = overview.value?.memory(id) {
        RowGroup(inset: 52) {
          Toggle("On", isOn: Binding(get: { memory.enabled }, set: { turn(memory, $0) })).listRowSurface()
        }

        Text(
          MemoryWords.readers(memory)
            + (overview.value?.enabled == false ? " Memory is off, so nothing reads or saves this." : "")
        )
        .cardFooter()

        entries(memory)
      } else {
        ContentUnavailableView("This memory is gone", systemImage: "brain")
      }
    }
    .pageTitle(overview.value?.memory(id)?.name ?? "Memory")
    .toggleStyle(.switch)
    .ringRefreshable { await overview.read(app.client) }
    .sheet(item: $editing) { MemoryEntryEditor(edit: $0, memory: id, overview: overview) }
  }

  @ViewBuilder private func entries(_ memory: MemorySummary) -> some View {
    let flagged = memory.entries.filter(\.flagged).count

    if flagged > 0 {
      Picker("Show entries", selection: $flaggedOnly) {
        Text("All \(memory.entries.count)").tag(false)
        Text("Flagged \(flagged)").tag(true)
      }
      .segmentedTabs(flaggedOnly)
      .padding(.top, 20)
    }

    RowGroup(inset: 52) {
      if memory.entries.isEmpty {
        Text(MemoryWords.empty)
          .foregroundStyle(Palette.muted)
          .listRowSurface()
      }

      ForEach(memory.shown(flaggedOnly: flaggedOnly && flagged > 0)) { entry in
        MemoryEntryRow(entry: entry) {
          act("Couldn't keep the entry") { try await $0.keepMemoryEntry(in: id, entry: entry.text) }
        } edit: {
          editing = EntryEdit(entry: entry.text)
        }
        .listRowSurface()
        .iconSwipeActions {
          Button("Remove", systemImage: "trash") { removing = entry }.swipe(.destroy)
        }
        .pointerMenu {
          Button("Edit", systemImage: "pencil") { editing = EntryEdit(entry: entry.text) }
          Button("Remove", systemImage: "trash", role: .destructive) { removing = entry }
        }
        .confirmationDialog("Remove this entry?", isPresented: $removing.presents(entry), titleVisibility: .visible) {
          Button("Remove", role: .destructive) {
            act("Couldn't remove the entry") { try await $0.changeMemoryEntry(in: id, entry: entry.text, to: nil) }
          }
        } message: {
          Text(entry.text)
        }
      }

      Button("Add entry", systemImage: "plus") { editing = EntryEdit(entry: nil) }.buttonStyle(ListRowStyle())
    }
    .disabled(busy)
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
