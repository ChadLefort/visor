import SwiftUI
import VisorKit

struct SplitBar: View {
  let split: Split
  let count: Int
  let open: () -> Void

  var body: some View {
    HStack {
      VStack(alignment: .leading, spacing: 2) {
        Text(split.chat ? "Runs ready to start" : "A split is ready to start").font(.subheadline.weight(.semibold))
        Text(count == 1 ? "1 part waits for you" : "\(count) parts wait for you").font(.caption)
          .foregroundStyle(Palette.muted)
      }

      Spacer()

      Button("Review", action: open)
        .fontWeight(.semibold)
        .buttonStyle(.glassProminent)
        .foregroundStyle(Palette.onAccent)
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 10)
    .glassEffect(Palette.glass, in: .rect(cornerRadius: 22))
    .padding(.horizontal, 12)
  }
}

struct SplitSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  @Environment(\.dismiss) private var dismiss
  @State private var draft: Draft?
  @State private var workflows: RunWorkflows?
  @State private var busy = false
  @State private var problem: String?
  @State private var editing: PartEdit?
  @State private var removing: SplitLine?

  private struct Draft {
    let basis: [SplitLine]
    let lines: [SplitLine]
  }

  private var split: Split? { model.snapshot?.split }
  private var proposed: [SplitLine] { split?.proposal?.lines ?? [] }
  private var lines: [SplitLine] { draft.flatMap { $0.basis == proposed ? $0.lines : nil } ?? proposed }
  private var chat: Bool { split?.chat ?? false }
  private var more: Bool { !(split?.runs.isEmpty ?? true) }

  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      VStack(alignment: .leading, spacing: 3) {
        Text(
          chat ? "Start runs from this chat" : more ? "More runs for this split" : "Split into separate conversations"
        )
        .font(.title3.weight(.bold))
        if chat {
          Text("This chat stays a chat. Each run stops where its line says and reports back here.")
            .font(.footnote).foregroundStyle(Palette.muted)
        }
      }
      .padding(.horizontal, 4)

      ScrollView {
        VStack(spacing: 10) {
          ForEach(lines) { line in
            SplitPartRow(
              line: line, chips: chips(line), stop: stop(line), removable: lines.count > 1,
              edit: { editing = PartEdit(line: line.id, title: line.title, brief: line.brief) },
              remove: { removing = line },
              stopAfter: { id in change(lines.map { $0.id == line.id ? stopping($0, after: id) : $0 }) })
          }
        }
      }
      .disabled(busy)

      if let problem {
        Text(problem).font(.footnote).foregroundStyle(Palette.red)
      }

      footer
    }
    .padding(EdgeInsets(top: 22, leading: 14, bottom: 16, trailing: 14))
    .presentationDetents([.medium, .large])
    .presentationDragIndicator(.visible)
    .task {
      guard let client = model.client else { return }

      do {
        workflows = try await RunWorkflows.load(client)
      } catch {
        problem = error.localizedDescription
      }
    }
    .onChange(of: proposed.isEmpty) { _, empty in if empty { dismiss() } }
    .sheet(item: $editing) { PartEditor(edit: $0, save: save) }
    .confirmationDialog(
      "Remove this part?", isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }),
      titleVisibility: .visible, presenting: removing
    ) { line in
      Button("Remove", role: .destructive) { change(lines.filter { $0.id != line.id }) }
    } message: { line in
      Text("\(line.title) won't start. You can add it back as a new part.")
    }
  }

  private var footer: some View {
    VStack(spacing: 8) {
      HStack(spacing: 10) {
        Button("Add a part") { editing = PartEdit(line: nil, title: "", brief: "") }
          .buttonStyle(.glass)
          .controlSize(.large)

        Button(action: start) {
          Text(startLabel).fontWeight(.semibold).frame(maxWidth: .infinity)
        }
        .buttonStyle(.glassProminent)
        .foregroundStyle(Palette.onAccent)
        .controlSize(.large)
      }
      .disabled(busy || lines.isEmpty)

      Text("Or reply to change the split.").font(.caption).foregroundStyle(Palette.dim)
    }
  }

  private var startLabel: String {
    let count = lines.count

    if chat { return count == 1 ? "Start 1 run" : "Start \(count) runs" }

    if more { return "Start \(count) more" }

    return count == 1 ? "Start 1 conversation" : "Start \(count) conversations"
  }

  private func chips(_ line: SplitLine) -> [String] {
    let project = line.project ?? model.ticket?.repository
    let workflow =
      line.chat == true ? "Chat" : line.workflow.map { workflows?.name(of: $0) ?? $0 } ?? "Project's workflow"

    return [
      project.map { path in
        app.dashboard?.projects?.first { $0.path == path }?.name ?? URL(fileURLWithPath: path).lastPathComponent
      },
      workflow,
      line.model.map { [$0.modelId, $0.thinkingLevel].compactMap(\.self).joined(separator: " · ") },
      line.instance.map { URL(string: $0)?.host() ?? $0 },
    ]
    .compactMap(\.self)
  }

  private func stop(_ line: SplitLine) -> SplitStop? {
    guard chat, line.chat != true, line.instance == nil else { return nil }

    let project = line.project ?? model.ticket?.repository
    let workflow = line.workflow ?? app.dashboard?.projects?.first { $0.path == project }?.workflow
    let stages = model.instance == nil && project != nil ? workflows?.stopStages(workflow) : nil

    return SplitStop(line, stages: stages)
  }

  private func stopping(_ line: SplitLine, after stage: String) -> SplitLine {
    var line = line

    line.stopsAfter = stage

    return line
  }

  private func save(_ edit: PartEdit) {
    guard let id = edit.line else {
      let taken = Set(lines.map(\.id) + (split?.runs.compactMap(\.line) ?? []))

      return change(
        lines + [SplitLine(id: SplitLine.newId(edit.title, taken: taken), title: edit.title, brief: edit.brief)])
    }

    change(
      lines.map { line in
        guard line.id == id else { return line }

        var line = line

        line.title = edit.title
        line.brief = edit.brief

        return line
      })
  }

  private func change(_ next: [SplitLine]) {
    draft = Draft(basis: proposed, lines: next)
    let key = model.key

    attempt { client in try await client.editSplit(key, lines: next) }
  }

  private func start() {
    let lines = lines
    let edited = lines != proposed
    let key = model.key

    attempt { client in
      if edited { try await client.editSplit(key, lines: lines) }

      try await client.startSplit(key, lines: lines)
      dismiss()
    }
  }

  private func attempt(_ action: @escaping @MainActor (VisorClient) async throws -> Void) {
    guard let client = model.client else { return }

    busy = true
    problem = nil
    Task {
      do {
        try await action(client)
      } catch {
        problem = error.localizedDescription
      }

      busy = false
    }
  }
}
