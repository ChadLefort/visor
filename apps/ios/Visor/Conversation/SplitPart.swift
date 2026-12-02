import SwiftUI
import VisorKit

struct SplitPartRow: View {
  let line: SplitLine
  let chips: [String]
  let stop: SplitStop?
  let removable: Bool
  let edit: () -> Void
  let remove: () -> Void
  let stopAfter: (String) -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 8) {
        Button(action: edit) {
          Text(line.title).font(.body.weight(.semibold)).foregroundStyle(Palette.text).lineLimit(2)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .buttonStyle(.plain)

        Button("Remove \(line.title)", systemImage: "xmark", action: remove)
          .labelStyle(.iconOnly)
          .foregroundStyle(Palette.dim)
          .frame(width: 32, height: 32)
          .disabled(!removable)
      }

      WrappingRow(spacing: 6) {
        Button(action: edit) {
          HStack(spacing: 4) {
            Text("Brief")
            Image(systemName: "chevron.right").font(.caption2.weight(.semibold))
          }
          .splitChip()
        }
        .buttonStyle(.plain)

        ForEach(chips, id: \.self) { Text($0).splitChip() }

        if let stop {
          stopChip(stop)
        }
      }
    }
    .padding(EdgeInsets(top: 12, leading: 14, bottom: 10, trailing: 12))
    .background(Palette.panelLight, in: .rect(cornerRadius: 20))
  }

  @ViewBuilder
  private func stopChip(_ stop: SplitStop) -> some View {
    if let stages = stop.stages, !stages.isEmpty {
      Menu {
        Picker("Stops after", selection: Binding(get: { line.stopsAfter ?? "" }, set: { stopAfter($0) })) {
          ForEach(stages) { Text($0.name).tag($0.id) }
        }
      } label: {
        Text(stop.label).splitChip(accent: true)
      }
    } else {
      Text(stop.label).splitChip(accent: true)
    }
  }
}

struct SplitStop {
  let stages: [TicketStage]?
  let label: String

  init(_ line: SplitLine, stages: [TicketStage]?) {
    self.stages = stages

    if let id = line.stopsAfter {
      label = "Stops after \(stages?.first { $0.id == id }?.name ?? id.capitalized)"
    } else {
      label = "Default stop"
    }
  }
}

struct PartEdit: Identifiable {
  let line: String?
  var title: String
  var brief: String

  var id: String { line ?? "" }
}

struct PartEditor: View {
  @Environment(\.dismiss) private var dismiss
  @State var edit: PartEdit
  let save: (PartEdit) -> Void

  var body: some View {
    NavigationStack {
      Form {
        TextField("Title", text: $edit.title)
        TextField("What it does", text: $edit.brief, axis: .vertical).lineLimit(4...14)
      }
      .scrollContentBackground(.hidden)
      .navigationTitle(edit.line == nil ? "New part" : "Edit part")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
        ToolbarItem(placement: .confirmationAction) {
          Button(edit.line == nil ? "Add" : "Save") {
            save(PartEdit(line: edit.line, title: trimmed(edit.title), brief: trimmed(edit.brief)))
            dismiss()
          }
          .disabled(trimmed(edit.title).isEmpty || trimmed(edit.brief).isEmpty)
        }
      }
    }
    .presentationDetents([.medium, .large])
  }

  private func trimmed(_ text: String) -> String { text.trimmingCharacters(in: .whitespacesAndNewlines) }
}

extension View {
  fileprivate func splitChip(accent: Bool = false) -> some View {
    font(.footnote)
      .foregroundStyle(accent ? Palette.accent : Palette.muted)
      .padding(.horizontal, 10)
      .frame(height: 30)
      .background(accent ? Palette.accentSoft : Palette.panel, in: .capsule)
  }
}
