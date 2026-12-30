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
          Toggle("On", isOn: Binding(get: { memory.enabled }, set: { overview.turn($0, memory, busy: $busy, in: app) }))
            .listRowSurface()
        }

        Text(
          MemoryWords.shared.readers(memory)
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
    let flagged = memory.flagged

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
        Text(MemoryWords.shared.empty)
          .foregroundStyle(Palette.muted)
          .listRowSurface()
      }

      ForEach(memory.shown(flaggedOnly: flaggedOnly && flagged > 0)) { entry in
        MemoryEntryRow(entry: entry) {
          overview.change(app, busy: $busy, "Couldn't keep the entry") {
            try await $0.keepMemoryEntry(in: id, entry: entry.text)
          }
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
            overview.change(app, busy: $busy, "Couldn't remove the entry") {
              try await $0.changeMemoryEntry(in: id, entry: entry.text, to: nil)
            }
          }
        } message: {
          Text(entry.text)
        }
      }

      Button("Add entry", systemImage: "plus") { editing = EntryEdit(entry: nil) }.buttonStyle(ListRowStyle())
    }
    .disabled(busy)
  }
}
