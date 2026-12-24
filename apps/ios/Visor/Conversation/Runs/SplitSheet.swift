import SwiftUI
import VisorKit

struct SplitSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  private let close = DetailDismiss()
  @State private var draft: Draft?
  @State private var workflows: RunWorkflows?
  @State private var places = SplitPlaces()
  @State private var submission = Submission()
  @State private var editing: PartEdit?
  @State private var removing: SplitLine?

  private struct Draft {
    let basis: [SplitLine]
    let lines: [SplitLine]
  }

  private var split: Split? { model.split }
  private var proposed: [SplitLine] { split?.proposal?.lines ?? [] }
  private var lines: [SplitLine] { draft.flatMap { $0.basis == proposed ? $0.lines : nil } ?? proposed }
  private var chat: Bool { split?.chat ?? false }

  private var projects: Set<String> {
    model.runPlaces(in: app).isEmpty ? [] : Set(lines.compactMap { $0.project ?? model.ticket?.repository })
  }

  private var held: String? {
    lines.lazy.compactMap { line in
      places.readiness(of: line, on: line.project ?? model.ticket?.repository, among: model.runPlaces(in: app))
    }
    .first(where: \.holds)?.text
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      VStack(alignment: .leading, spacing: 3) {
        Text(split?.heading ?? "").font(.title3.weight(.bold))
        if chat { Text(Sentences.shared.splitNote).font(.footnote).foregroundStyle(Palette.muted) }
      }
      .padding(.horizontal, 4)

      parts

      footer
    }
    .padding(EdgeInsets(top: 22, leading: 14, bottom: 16, trailing: 14))
    .drawer()
    .presentationDragIndicator(.visible)
    .task {
      guard let client = model.client else { return }

      do {
        workflows = try await RunWorkflows.load(client)
      } catch {
        submission.problem = error.localizedDescription
      }
    }
    .task { if app.catalog.models.isEmpty { await app.catalog.load() } }
    .task(id: projects) {
      while !Task.isCancelled {
        await places.ask(about: projects, in: model)
        try? await Task.sleep(for: RunPoll.instances)
      }
    }
    .onChange(of: proposed.isEmpty) { _, empty in if empty { close() } }
    .detailSheet(item: $editing) { PartEditor(edit: $0, save: save) }
  }

  @ViewBuilder private var parts: some View {
    ScrollView {
      VStack(spacing: 10) { ForEach(lines) { row($0) } }
    }
    .scrollEdgeFades()
    .disabled(submission.sending)

    if let problem = submission.problem {
      Text(problem).font(.footnote).foregroundStyle(Palette.red)
    }
  }

  private func row(_ line: SplitLine) -> some View {
    SplitPartRow(
      line: line, removable: lines.count > 1,
      edit: { editing = PartEdit(line: line.id, title: line.title, brief: line.brief) },
      remove: { removing = line }
    ) {
      SplitLineChoices(
        line: line, home: model.ticket?.repository, workflows: workflows, stop: stop(line), places: places,
        change: { next in change(lines.map { $0.id == next.id ? next : $0 }) })
    }
    .confirmationDialog("Remove this part?", isPresented: $removing.presents(line), titleVisibility: .visible) {
      Button("Remove", role: .destructive) { change(lines.filter { $0.id != line.id }) }
    } message: {
      Text("\(line.title) won't start. You can add it back as a new part.")
    }
  }

  private var footer: some View {
    VStack(spacing: 8) {
      HStack(spacing: 10) {
        Button("Add a part") { editing = PartEdit(line: nil, title: "", brief: "") }
          .glassButton()
          .controlSize(.large)

        Button(action: start) {
          Text(split?.startLabel(lines.count) ?? "").fontWeight(.semibold).frame(maxWidth: .infinity)
        }
        .glassButton(prominent: true)
        .foregroundStyle(Palette.onAccent)
        .controlSize(.large)
        .disabled(held != nil)
      }
      .disabled(submission.sending || lines.isEmpty)

      Text(held ?? "Or reply to change the split.").font(.caption).foregroundStyle(Palette.dim)
    }
  }

  private func stop(_ line: SplitLine) -> SplitStop? {
    guard chat, line.chat != true, line.instance == nil else { return nil }

    let project = line.project ?? model.ticket?.repository
    let workflow = line.workflow ?? app.dashboard?.projects?.first { $0.path == project }?.workflow
    let stages = project != nil ? workflows?.stopStages(workflow) : nil

    return SplitStop(line, stages: stages)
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

    attempt { client in try await client.save(SplitEdit(lines: next), in: key) }
  }

  private func start() {
    let lines = lines
    let edited = lines != proposed
    let key = model.key

    attempt { client in
      if edited { try await client.save(SplitEdit(lines: lines), in: key) }

      try await client.start(SplitEdit(lines: lines), in: key)
      close()
    }
  }

  private func attempt(_ action: @escaping @MainActor (VisorClient) async throws -> Void) {
    guard let client = model.client else { return }

    submission.run { try await action(client) }
  }
}
