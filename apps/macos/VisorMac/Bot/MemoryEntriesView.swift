import SwiftUI
import VisorKit

struct MemoryEntriesView: View {
  @Environment(AppModel.self) private var app
  let id: String
  let overview: Resource<MemoryOverview>
  let back: () -> Void
  @State private var flaggedOnly = false
  @State private var chosen: String?
  @State private var editing: EntryEdit?
  @State private var draft = ""
  @State private var removing: MemoryEntry?
  @State private var busy = false

  var body: some View {
    List(selection: $chosen) {
      if let memory = overview.value?.memory(id) {
        VStack(alignment: .leading, spacing: Space.md) {
          HStack(spacing: Space.md) {
            VStack(alignment: .leading, spacing: 3) {
              Text("On").font(.system(size: 14.5)).foregroundStyle(Palette.text)
              Text(
                MemoryWords.readers(memory)
                  + (overview.value?.enabled == false ? " Memory is off, so nothing reads or saves this." : "")
              )
              .font(.system(size: 12.5)).foregroundStyle(Palette.muted).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: Space.md)
            Toggle("\(memory.name) on", isOn: Binding(get: { memory.enabled }, set: { turn(memory, $0) }))
              .labelsHidden()
              .toggleStyle(BoardSwitchStyle())
          }

          MemoryMeter(memory: memory).frame(maxWidth: 320)
        }
        .padding(.vertical, Space.sm)
        .frame(minHeight: ConversationRowLabel.height)
        .selectionDisabled()
        .cardRow(first: true, last: true)

        entries(memory)
      }
    }
    .modifier(SettingsPane())
    .contextMenu(forSelectionType: String.self) { _ in
    } primaryAction: { texts in
      if !locked, let text = texts.first { edit(text) }
    }
    .focusSection()
    .onExitCommand(perform: leave)
    .disabled(busy)
    .overlay {
      if overview.value != nil, overview.value?.memory(id) == nil {
        ContentUnavailableView("This memory is gone", systemImage: "brain")
      }
    }
    .ringRefreshable { await overview.read(app.client) }
  }

  @ViewBuilder private func entries(_ memory: MemorySummary) -> some View {
    let flagged = memory.entries.filter(\.flagged).count
    let shown = memory.shown(flaggedOnly: flaggedOnly && flagged > 0)

    HStack(spacing: Space.sm) {
      Image(systemName: "brain").font(.system(size: 15)).foregroundStyle(Palette.muted).frame(width: 20)
      Text("Entries").font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.text)
      Text(memory.entries.count, format: .number).font(.system(size: 12)).foregroundStyle(Palette.dim)

      Spacer(minLength: Space.md)

      if flagged > 0 {
        DeskSegments(
          label: "Show entries", selection: $flaggedOnly,
          choices: [(false, "All \(memory.entries.count)"), (true, "Flagged \(flagged)")]
        )
        .disabled(locked)
      }
    }
    .cardHeader(open: true)

    if memory.entries.isEmpty {
      Text(MemoryWords.empty).foregroundStyle(Palette.muted)
        .frame(minHeight: Space.rowHeight)
        .selectionDisabled()
        .cardRow(last: false)
    }

    ForEach(shown) { entry in
      Group {
        if editing?.entry == entry.text {
          editor(for: entry.text)
        } else {
          EntryRow(entry: entry) {
            keep(entry)
          } edit: {
            edit(entry.text)
          }
          .disabled(locked)
        }
      }
      .padding(.vertical, Space.sm)
      .tag(entry.text)
      .itemActions {
        Group {
          Button("Edit", systemImage: "pencil") { edit(entry.text) }
          if entry.flagged { Button("Keep", systemImage: "checkmark") { keep(entry) } }
        }
        .disabled(locked)
        Button("Copy", systemImage: "doc.on.doc") { Clipboard.copy(entry.text) }
        Divider()
        Button("Remove", systemImage: "trash", role: .destructive) { removing = entry }.disabled(locked)
      }
      .cardRow(last: false, chosen: chosen == entry.text)
      .confirmationDialog("Remove this entry?", isPresented: $removing.presents(entry), titleVisibility: .visible) {
        Button("Remove", role: .destructive) {
          act("Couldn't remove the entry") { try await $0.changeMemoryEntry(in: id, entry: entry.text, to: nil) }
        }
      } message: {
        Text(entry.text)
      }
    }

    Group {
      if let editing, editing.entry == nil {
        editor(for: nil).padding(.vertical, Space.sm)
      } else {
        Button("Add entry", systemImage: "plus") { edit(nil) }
          .buttonStyle(.borderless)
          .disabled(locked)
          .foregroundStyle(locked ? Palette.dim : Palette.accent)
          .frame(minHeight: Space.rowHeight)
      }
    }
    .selectionDisabled()
    .cardRow(last: true)
  }

  private func leave() {
    guard let editing else { return back() }

    if draft == editing.entry ?? "" { self.editing = nil }
  }

  private var locked: Bool {
    guard let editing else { return false }

    return editing.entry.map { entry in
      overview.value?.memory(id)?.entries.contains { $0.text == entry } == true
    } ?? true
  }

  private func editor(for entry: String?) -> some View {
    MarkdownInPlaceEditor(
      text: $draft, saved: entry ?? "", prompt: entry == nil ? "New entry" : "Entry",
      saveTitle: entry == nil ? "Add" : "Save", height: .grows(min: 72, max: 220)
    ) {
      MarkdownText(text: $0)
    } save: {
      let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)

      return await overview.change(app, entry == nil ? "Couldn't add the entry" : "Couldn't save the entry") {
        try await $0.changeMemoryEntry(in: id, entry: entry, to: text)
      }
    } close: {
      editing = nil
    }
  }

  private func edit(_ entry: String?) {
    draft = entry ?? ""
    editing = EntryEdit(entry: entry)
  }

  private func keep(_ entry: MemoryEntry) {
    act("Couldn't keep the entry") { try await $0.keepMemoryEntry(in: id, entry: entry.text) }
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

private struct MemoryMeter: View {
  let memory: MemorySummary

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xxs) {
      SegmentedBar(
        fraction: Double(memory.used) / Double(memory.limit), tint: memory.nearlyFull ? Palette.yellow : Palette.accent
      )
      .accessibilityLabel("\(memory.name) size")

      Text(memory.size).font(.system(size: 12.5)).foregroundStyle(Palette.muted).monospacedDigit()
    }
  }
}

private struct EntryRow: View {
  let entry: MemoryEntry
  let keep: () -> Void
  let edit: () -> Void

  var body: some View {
    HStack(alignment: .center, spacing: Space.lg) {
      VStack(alignment: .leading, spacing: 6) {
        if entry.flagged {
          Label("Flagged", systemImage: "exclamationmark.triangle.fill")
            .font(.system(size: 12, weight: .semibold)).foregroundStyle(Palette.yellow)
        }

        MarkdownText(text: entry.text).font(.system(size: 14.5)).foregroundStyle(Palette.text)

        status?.font(.system(size: 12.5)).foregroundStyle(entry.flagged ? Palette.yellow : Palette.dim)
      }
      .frame(maxWidth: .infinity, alignment: .leading)

      HStack(spacing: Space.xs) {
        if entry.flagged { Button("Keep", action: keep).buttonStyle(BoardButtonStyle(prominent: true, small: true)) }
        Button("Edit", action: edit).buttonStyle(BoardButtonStyle(small: true))
      }
      .fixedSize()
    }
  }

  private var status: Text? {
    if entry.flagged {
      let verdict = MemoryWords.verdict(entry.verdict == .outdated ? .outdated : .repeated)

      return Text("\(Text(verdict).bold()) \(entry.reason ?? "")")
    }

    if entry.kept == true { return Text(MemoryWords.kept) }

    if entry.verdict == .current { return Text("\(Image(systemName: "checkmark")) \(MemoryWords.verdict(.current))") }

    if entry.verdict == .unknown { return Text(MemoryWords.verdict(.unknown)) }

    return nil
  }
}
