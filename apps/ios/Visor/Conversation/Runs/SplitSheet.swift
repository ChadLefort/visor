import SwiftUI
import VisorKit

struct SplitBar: View {
  let split: Split
  let count: Int
  let open: () -> Void

  var body: some View {
    HStack {
      VStack(alignment: .leading, spacing: 2) {
        Text(split.chat ? "Runs ready to start" : "A split is ready to start").font(
          ChatFont.subheadline.weight(.semibold))
        Text(count == 1 ? "1 part waits for you" : "\(count) parts wait for you").font(ChatFont.caption)
          .foregroundStyle(Palette.muted)
      }

      Spacer()

      Button("Review", action: open).composerBarAction()
    }
    .composerBar()
  }
}

struct SplitSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  #if os(macOS)
    let close: () -> Void
  #else
    private let close = DetailDismiss()
  #endif
  @State private var draft: Draft?
  @State private var workflows: RunWorkflows?
  @State private var submission = Submission()
  @State private var editing: PartEdit?
  @State private var removing: SplitLine?
  #if os(macOS)
    @State private var partsHeight: CGFloat = 420
  #endif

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
    Group {
      #if os(macOS)
        deskCard
      #else
        VStack(alignment: .leading, spacing: 12) {
          VStack(alignment: .leading, spacing: 3) {
            Text(heading).font(.title3.weight(.bold))
            if chat { Text(note).font(.footnote).foregroundStyle(Palette.muted) }
          }
          .padding(.horizontal, 4)

          parts

          footer
        }
        .padding(EdgeInsets(top: 22, leading: 14, bottom: 16, trailing: 14))
        .drawer()
        .presentationDragIndicator(.visible)
      #endif
    }
    .task {
      guard let client = model.client else { return }

      do {
        workflows = try await RunWorkflows.load(client)
      } catch {
        submission.problem = error.localizedDescription
      }
    }
    .task { if app.catalog.models.isEmpty { await app.catalog.load() } }
    .onChange(of: proposed.isEmpty) { _, empty in if empty { close() } }
    #if !os(macOS)
      .detailSheet(item: $editing) { PartEditor(edit: $0, save: save) }
    #endif
  }

  private var heading: String {
    chat ? "Start runs from this chat" : more ? "More runs for this split" : "Split into separate conversations"
  }

  private var note: String { "This chat stays a chat. Each run stops where its line says and reports back here." }

  @ViewBuilder private var parts: some View {
    #if os(macOS)
      ScrollViewReader { scroll in
        ScrollView {
          VStack(spacing: 10) {
            ForEach(lines) { line in
              if let edit = editing, edit.line == line.id { editor(edit) } else { row(line) }
            }

            if let edit = editing, edit.line == nil { editor(edit) }
          }
          .onGeometryChange(for: CGFloat.self) {
            $0.size.height
          } action: {
            partsHeight = $0
            if let editing { scroll.scrollTo(editing.id) }
          }
        }
      }
      .frame(maxHeight: min(420, partsHeight))
      .scrollEdgeFades()
      .disabled(submission.sending)
    #else
      ScrollView {
        VStack(spacing: 10) { ForEach(lines) { row($0) } }
      }
      .scrollEdgeFades()
      .disabled(submission.sending)
    #endif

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
        line: line, home: model.ticket?.repository, workflows: workflows, stop: stop(line),
        change: { next in change(lines.map { $0.id == next.id ? next : $0 }) })
    }
    .confirmationDialog("Remove this part?", isPresented: $removing.presents(line), titleVisibility: .visible) {
      Button("Remove", role: .destructive) { change(lines.filter { $0.id != line.id }) }
    } message: {
      Text("\(line.title) won't start. You can add it back as a new part.")
    }
  }

  #if os(macOS)
    private func editor(_ edit: PartEdit) -> some View {
      PartEditor(edit: edit, save: save) { editing = nil }.id(edit.id)
    }

    private var deskCard: some View {
      VStack(alignment: .leading, spacing: 0) {
        HStack(alignment: .top, spacing: Space.md) {
          VStack(alignment: .leading, spacing: 2) {
            Text(heading).font(.system(size: 16, weight: .semibold)).foregroundStyle(Palette.text)
            if chat { Text(note).font(.system(size: 14)).foregroundStyle(Palette.muted) }
          }
          .frame(maxWidth: .infinity, alignment: .leading)

          Button("Hide the split", systemImage: "chevron.down") { close() }
            .labelStyle(.iconOnly)
            .buttonStyle(DrawerToolStyle())
            .keyboardShortcut(editing == nil ? .cancelAction : nil)
            .hint("Hide the split", keys: KeyChord.plain("Escape").macLabel)
        }
        .padding(.horizontal, DrawerLook.side)
        .padding(.vertical, Space.sm)

        parts.padding(.horizontal, DrawerLook.side)

        DrawerFooter { deskFooter }
      }
      .boardCard()
    }

    private var deskFooter: some View {
      HStack(spacing: Space.sm) {
        Text("Or reply to change the split.").font(.system(size: 12.5)).foregroundStyle(Palette.dim)
          .frame(maxWidth: .infinity, alignment: .leading)

        Button("Add a part") { editing = PartEdit(line: nil, title: "", brief: "") }
          .buttonStyle(BoardButtonStyle())

        Button(startLabel, action: start)
          .buttonStyle(BoardButtonStyle(prominent: true))
          .keyboardShortcut(.defaultAction)
      }
      .disabled(submission.sending || lines.isEmpty || editing != nil)
    }
  #endif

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
      .disabled(submission.sending || lines.isEmpty)

      Text("Or reply to change the split.").font(.caption).foregroundStyle(Palette.dim)
    }
  }

  private var startLabel: String {
    let count = lines.count

    if chat { return count == 1 ? "Start 1 run" : "Start \(count) runs" }

    if more { return "Start \(count) more" }

    return count == 1 ? "Start 1 conversation" : "Start \(count) conversations"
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

    attempt { client in try await client.editSplit(key, lines: next) }
  }

  private func start() {
    let lines = lines
    let edited = lines != proposed
    let key = model.key

    attempt { client in
      if edited { try await client.editSplit(key, lines: lines) }

      try await client.startSplit(key, lines: lines)
      close()
    }
  }

  private func attempt(_ action: @escaping @MainActor (VisorClient) async throws -> Void) {
    guard let client = model.client else { return }

    submission.run { try await action(client) }
  }
}
