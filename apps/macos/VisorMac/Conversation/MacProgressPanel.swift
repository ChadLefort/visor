import SwiftUI
import VisorKit

struct MacProgressPanel: View {
  private static let maxListHeight: CGFloat = 440

  @Environment(ConversationModel.self) private var model
  let close: () -> Void
  let addRun: () -> Void
  @Environment(Keyboard.self) private var keyboard
  @Environment(\.openAgent) private var openAgent
  @State private var combining: [Run] = []
  @State private var showsDone = false
  @AppStorage("checklist.folded") private var folded = Folded()
  @FocusState private var focused: Bool

  private var todos: [ConversationTodo] { model.todos }
  private var agents: [StageAgent] { model.helpers }
  private var runs: [Run] { model.split?.runs ?? [] }
  private var staged: Ticket? { model.ticket.flatMap { $0.kind.hasStages ? $0 : nil } }
  private var doneCount: Int { todos.filter(\.done).count }
  private var runningCount: Int { agents.filter(\.running).count }

  private var shortcutLabel: String {
    keyboard.preferences.keys.labels("mac.checklist").first ?? "⇧⌘C"
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      header
      scrollableBody
      footer
    }
    .padding(EdgeInsets(top: 18, leading: 20, bottom: 16, trailing: 20))
    .background(PopoverSurface.fill, in: .rect(cornerRadius: PopoverWidth.radius))
    .overlay { PopoverSurface.edge }
    .shadow(color: .black.opacity(0.28), radius: 22, y: 10)
    .focusable()
    .focusEffectDisabled()
    .focused($focused)
    .onAppear { focused = true }
    .onKeyPress(.escape) {
      close()

      return .handled
    }
    .combinesRuns($combining)
    .onChange(of: Set(agents.filter(\.running).map(\.id))) { before, now in
      if !now.isSubset(of: before) { folded.ids.remove("agents") }
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel(staged == nil ? "Checklist" : "Stages and checklist")
  }

  private var header: some View {
    HStack(spacing: 10) {
      Image(systemName: staged == nil ? "checklist" : "arrow.triangle.branch")
        .font(.system(size: 16, weight: .medium))
        .foregroundStyle(Palette.muted)
        .accessibilityHidden(true)

      Text(staged == nil ? "Checklist" : "Stages")
        .font(.desk(.reading, weight: .semibold))
        .foregroundStyle(Palette.muted)

      if let staged {
        countPill("\(staged.stageSteps.filter(\.passed).count)/\(staged.stages.count)", color: Palette.text)
      } else if !todos.isEmpty {
        todoCount
      }

      Spacer(minLength: 0)

      Text("esc")
        .font(.mono(.caption))
        .foregroundStyle(Palette.dim)

      Button("Close checklist", systemImage: "chevron.up", action: close)
        .labelStyle(.iconOnly)
        .buttonStyle(HoverRowStyle(radius: 6))
        .font(.system(size: 13, weight: .semibold))
        .foregroundStyle(Palette.muted)
        .frame(width: 24, height: 24)
        .contentShape(.rect)
        .keyboardShortcut(.cancelAction)
        .hint("Close checklist", keys: KeyChord.plain("Escape").macLabel)
    }
    .padding(.bottom, 6)
  }

  private var scrollableBody: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 0) {
        if let staged {
          StageList(ticket: staged).padding(.top, Space.xs)

          divider

          sectionHeader("todos", symbol: "checklist", title: "Checklist") { if !todos.isEmpty { todoCount } }
        }

        if staged == nil || !folded.ids.contains("todos") { checklistSection }

        if !agents.isEmpty { agentsSection }

        if !runs.isEmpty { runsSection }

        if let council = model.council?.runs.last {
          VStack(alignment: .leading, spacing: Space.sm) {
            CouncilSection(run: council, agents: model.agents) {
              openAgent($0)
              close()
            }
          }
          .padding(.top, Space.sm)
        }
      }
    }
    .scrollBounceBehavior(.basedOnSize)
    .frame(maxHeight: Self.maxListHeight)
    .fixedSize(horizontal: false, vertical: true)
    .scrollEdgeFades()
  }

  @ViewBuilder private var checklistSection: some View {
    if todos.isEmpty {
      Text("No checklist yet. Add one with /todo.")
        .font(.desk(.row))
        .foregroundStyle(Palette.dim)
        .padding(.vertical, 6)
    } else {
      let open = todos.filter(\.working) + todos.filter { !$0.done && !$0.working }
      let done = todos.filter(\.done)

      ForEach(open.isEmpty ? done : open) { todoRow($0) }

      if !open.isEmpty, !done.isEmpty {
        Button {
          DeskMotion.panel { showsDone.toggle() }
        } label: {
          HStack(spacing: Space.sm) {
            FoldChevron(open: showsDone)
            Text("\(done.count) done")
            Spacer(minLength: 0)
          }
          .font(.desk(.row))
          .foregroundStyle(Palette.muted)
          .padding(.vertical, 6)
          .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityValue(showsDone ? "Shown" : "Folded")

        if showsDone { ForEach(done) { todoRow($0) } }
      }
    }
  }

  private func todoRow(_ todo: ConversationTodo) -> some View {
    TodoLine(todo: todo, agents: agents.filter { $0.todo == todo.id })
      .font(.desk(.row))
      .buttonStyle(.plain)
      .itemActions { Button("Copy", systemImage: "doc.on.doc") { Clipboard.copy(todo.subject) } }
      .environment(
        \.openAgent,
        OpenAgent {
          openAgent($0)
          close()
        })
  }

  private func sectionHeader(
    _ id: String, symbol: String, title: String, @ViewBuilder pill: () -> some View
  ) -> some View {
    let open = $folded[open: id]

    return Button {
      DeskMotion.panel { open.wrappedValue.toggle() }
    } label: {
      HStack(spacing: 10) {
        Image(systemName: symbol)
          .font(.system(size: 15, weight: .medium))
          .foregroundStyle(Palette.muted)
          .accessibilityHidden(true)

        Text(title)
          .font(.desk(.reading, weight: .semibold))
          .foregroundStyle(Palette.muted)

        pill()

        Spacer(minLength: 0)

        FoldChevron(open: open.wrappedValue)
      }
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityAddTraits(.isHeader)
    .accessibilityValue(open.wrappedValue ? "Expanded" : "Collapsed")
  }

  private var agentsSection: some View {
    VStack(alignment: .leading, spacing: 0) {
      divider

      sectionHeader("agents", symbol: "point.3.connected.trianglepath.dotted", title: "Agents") {
        countPill(
          runningCount > 0 ? "\(runningCount) working" : "\(agents.count)",
          color: runningCount > 0 ? Palette.accent : Palette.text)
      }
      .padding(.bottom, 8)

      if !folded.ids.contains("agents") {
        ForEach(agents) { agent in
          ChecklistAgentRow(agent: agent) {
            openAgent(agent)
            close()
          }
        }
      }
    }
  }

  private var runsSection: some View {
    VStack(alignment: .leading, spacing: 8) {
      divider

      sectionHeader("runs", symbol: "square.stack.3d.up", title: "Runs") {
        countPill("\(runs.count)", color: Palette.text)
      }

      if !folded.ids.contains("runs") { RunList(runs: runs) }

      if !folded.ids.contains("runs"), let combinable = model.split?.combinableRuns, !combinable.isEmpty {
        Button("Combine into one stack", systemImage: "square.stack.3d.up") { combining = combinable }
          .buttonStyle(BoardButtonStyle())
      }
    }
  }

  private var footer: some View {
    HStack(spacing: Space.sm) {
      Button(action: addRun) {
        HStack(spacing: 5) {
          Image(systemName: "plus").font(.system(size: 12, weight: .semibold))
          Text("Add a run")
        }
        .font(.desk(.row, weight: .medium))
        .foregroundStyle(Palette.accent)
        .padding(.vertical, 4)
        .contentShape(.rect)
      }
      .buttonStyle(.plain)

      Spacer(minLength: 0)

      HStack(spacing: 4) {
        Text(shortcutLabel).font(.desk(.caption, weight: .medium))
        Text("toggles").font(.mono(.caption))
      }
      .foregroundStyle(Palette.dim)
    }
    .padding(.top, 10)
  }

  private var todoCount: some View { countPill("\(doneCount)/\(todos.count)", color: Palette.text) }

  private var divider: some View {
    Rectangle().fill(Palette.border).frame(height: 1).padding(.vertical, 12)
  }

  private func countPill(_ text: String, color: Color) -> some View {
    Text(text)
      .font(.mono(.caption, weight: .semibold))
      .foregroundStyle(color)
      .padding(.horizontal, 8)
      .padding(.vertical, 3)
      .background(Palette.panelDark, in: .capsule)
  }
}

private struct ChecklistAgentRow: View {
  let agent: StageAgent
  let open: () -> Void

  var body: some View {
    Button(action: open) {
      HStack(spacing: 12) {
        SubagentBadge(agent: agent, side: 22)

        Text(agent.name)
          .font(.desk(.row, weight: .medium))
          .foregroundStyle(Palette.text)
          .lineLimit(1)
          .fixedSize()

        Text(detail)
          .font(.desk(.body))
          .foregroundStyle(Palette.dim)
          .lineLimit(1)
          .frame(maxWidth: .infinity, alignment: .leading)

        AgentRuntime(model: agent.model, thinking: agent.thinking)
          .font(.mono(.caption))
          .foregroundStyle(Palette.dim)
          .fixedSize()

        SubagentStatusMark(agent: agent)

        Image(systemName: "chevron.right")
          .font(.system(size: 11, weight: .semibold))
          .foregroundStyle(Palette.dim)
      }
      .padding(.horizontal, 8)
      .padding(.vertical, 8)
      .rowHighlight()
    }
    .buttonStyle(.plain)
    .padding(.horizontal, -8)
    .help("Open \(agent.name)")
    .itemActions {
      Button("Open", systemImage: "sidebar.right", action: open)
      Button("Copy assignment", systemImage: "doc.on.doc") { Clipboard.copy(agent.assignment) }

      if let summary = agent.summary {
        Button("Copy result", systemImage: "doc.on.clipboard") { Clipboard.copy(summary) }
      }
    }
  }

  private var detail: String {
    let preview = agent.running ? agent.assignment : (agent.summary ?? agent.assignment)
    let firstLine = String(preview.prefix { !$0.isNewline })
    let lead = agent.background == true && agent.running ? "Background" : (agent.running ? nil : agent.statusLabel)

    return [lead, firstLine].compactMap { $0?.isEmpty == false ? $0 : nil }.joined(separator: " · ")
  }
}
