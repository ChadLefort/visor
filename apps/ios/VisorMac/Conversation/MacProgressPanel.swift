import SwiftUI
import VisorKit

struct MacProgressPanel: View {
  private static let maxListHeight: CGFloat = 440

  let snapshot: ConversationSnapshot
  let close: () -> Void
  let addRun: () -> Void
  @Environment(Keyboard.self) private var keyboard
  @Environment(\.openAgent) private var openAgent
  @State private var combining: [Run] = []
  @FocusState private var focused: Bool

  private var todos: [ConversationTodo] { snapshot.todos ?? [] }
  private var agents: [StageAgent] { snapshot.helpers }
  private var runs: [Run] { snapshot.split?.runs ?? [] }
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
    .glassPanel(radius: PopoverWidth.radius, tint: 0.94)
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
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Checklist")
  }

  private var header: some View {
    HStack(spacing: 10) {
      Image(systemName: "checklist")
        .font(.system(size: 16, weight: .medium))
        .foregroundStyle(Palette.muted)
        .accessibilityHidden(true)

      Text("Checklist")
        .font(.system(size: 15, weight: .semibold))
        .foregroundStyle(Palette.muted)

      if !todos.isEmpty {
        countPill("\(doneCount)/\(todos.count)", color: Palette.text)
      }

      Spacer(minLength: 0)

      Text("esc")
        .font(.mono(12))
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
        checklistSection

        if !agents.isEmpty { agentsSection }

        if !runs.isEmpty { runsSection }

        if let council = snapshot.council?.runs.last {
          divider
          CouncilSection(run: council, agents: snapshot.agents ?? []) {
            openAgent($0)
            close()
          }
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
        .font(.system(size: 14))
        .foregroundStyle(Palette.dim)
        .padding(.vertical, 6)
    } else {
      ForEach(todos) { todo in
        ChecklistDropRow(
          todo: todo,
          agents: agents.filter { $0.todo == todo.id }
        ) { agent in
          openAgent(agent)
          close()
        }
      }
    }
  }

  private var agentsSection: some View {
    VStack(alignment: .leading, spacing: 0) {
      divider

      HStack(spacing: 10) {
        Image(systemName: "point.3.connected.trianglepath.dotted")
          .font(.system(size: 15, weight: .medium))
          .foregroundStyle(Palette.muted)
          .accessibilityHidden(true)

        Text("Agents")
          .font(.system(size: 15, weight: .semibold))
          .foregroundStyle(Palette.muted)

        countPill(
          runningCount > 0 ? "\(runningCount) working" : "\(agents.count)",
          color: runningCount > 0 ? Palette.accent : Palette.text)
      }
      .padding(.bottom, 8)

      ForEach(agents) { agent in
        ChecklistAgentRow(agent: agent) {
          openAgent(agent)
          close()
        }
      }
    }
  }

  private var runsSection: some View {
    VStack(alignment: .leading, spacing: 8) {
      divider

      HStack(spacing: 10) {
        Image(systemName: "square.stack.3d.up")
          .font(.system(size: 15, weight: .medium))
          .foregroundStyle(Palette.muted)
          .accessibilityHidden(true)

        Text("Runs")
          .font(.system(size: 15, weight: .semibold))
          .foregroundStyle(Palette.muted)

        countPill("\(runs.count)", color: Palette.text)
      }

      ForEach(runs) { run in RunRow(run: run) }

      if let combinable = snapshot.split?.combinableRuns, !combinable.isEmpty {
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
        .font(.system(size: 13.5, weight: .medium))
        .foregroundStyle(Palette.accent)
        .padding(.vertical, 4)
        .contentShape(.rect)
      }
      .buttonStyle(.plain)

      Spacer(minLength: 0)

      HStack(spacing: 4) {
        Text(shortcutLabel).font(.system(size: 12, weight: .medium))
        Text("toggles").font(.mono(12))
      }
      .foregroundStyle(Palette.dim)
    }
    .padding(.top, 10)
  }

  private var divider: some View {
    Rectangle().fill(Palette.border).frame(height: 1).padding(.vertical, 12)
  }

  private func countPill(_ text: String, color: Color) -> some View {
    Text(text)
      .font(.mono(12, weight: .semibold))
      .foregroundStyle(color)
      .padding(.horizontal, 8)
      .padding(.vertical, 3)
      .background(Palette.panelDark, in: .capsule)
  }
}

private struct ChecklistDropRow: View {
  let todo: ConversationTodo
  let agents: [StageAgent]
  let onOpenAgent: (StageAgent) -> Void
  @State private var expanded = false

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      if todo.detail != nil {
        Button {
          DeskMotion.panel { expanded.toggle() }
        } label: {
          row.contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityValue(expanded ? "Expanded" : "Collapsed")
      } else {
        row
      }

      if expanded, let detail = todo.detail {
        Text(RunDetails.inline(detail))
          .font(.system(size: 13))
          .lineSpacing(2)
          .foregroundStyle(Palette.muted)
          .textSelection(.enabled)
          .padding(.leading, 30)
      }

      if !agents.isEmpty {
        HStack(spacing: Space.xs) {
          ForEach(agents) { agent in
            Button {
              onOpenAgent(agent)
            } label: {
              TodoAgent(agent: agent)
            }
            .buttonStyle(.plain)
            .help("Open \(agent.name)")
          }
        }
        .padding(.leading, 30)
      }
    }
    .padding(.vertical, 7)
    .itemActions { Button("Copy", systemImage: "doc.on.doc") { Clipboard.copy(todo.subject) } }
  }

  private var row: some View {
    HStack(alignment: .top, spacing: 12) {
      mark.frame(width: 18, height: 21)

      if todo.id.hasPrefix("owner-") {
        Text("You")
          .font(.system(size: 11, weight: .semibold))
          .foregroundStyle(Palette.accent)
          .padding(.horizontal, 6)
          .frame(height: 19)
          .background(Palette.accent.opacity(0.14), in: .capsule)
      }

      Text(todo.subject)
        .font(.system(size: 15))
        .strikethrough(todo.done, color: Palette.dim.opacity(0.6))
        .foregroundStyle(todo.done ? Palette.muted : Palette.text)
        .frame(maxWidth: .infinity, alignment: .leading)

      if todo.working {
        Text("working")
          .font(.mono(12))
          .foregroundStyle(Palette.dim)
          .padding(.top, 2)
      }

      if todo.detail != nil {
        Image(systemName: "chevron.right")
          .font(.system(size: 10, weight: .semibold))
          .foregroundStyle(Palette.dim)
          .rotationEffect(.degrees(expanded ? 90 : 0))
          .padding(.top, 5)
      }
    }
    .accessibilityElement(children: .combine)
    .accessibilityLabel("\(todo.subject): \(todo.status.replacingOccurrences(of: "_", with: " "))")
  }

  @ViewBuilder private var mark: some View {
    if todo.done {
      Image(systemName: "checkmark")
        .font(.system(size: 13, weight: .bold))
        .foregroundStyle(Palette.accent)
    } else if todo.working {
      LoadingRing(size: .small)
    } else {
      RoundedRectangle(cornerRadius: 4, style: .continuous)
        .strokeBorder(Palette.dim, lineWidth: 1.6)
        .frame(width: 15, height: 15)
    }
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
          .font(.system(size: 14.5, weight: .medium))
          .foregroundStyle(Palette.text)
          .lineLimit(1)
          .fixedSize()

        Text(detail)
          .font(.system(size: 13))
          .foregroundStyle(Palette.dim)
          .lineLimit(1)
          .frame(maxWidth: .infinity, alignment: .leading)

        AgentRuntime(agent: agent)
          .font(.mono(11.5))
          .foregroundStyle(Palette.dim)
          .fixedSize()

        statusMark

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
      Button("Copy Assignment", systemImage: "doc.on.doc") { Clipboard.copy(agent.assignment) }

      if let summary = agent.summary {
        Button("Copy Result", systemImage: "doc.on.clipboard") { Clipboard.copy(summary) }
      }
    }
  }

  private var detail: String {
    let preview = agent.running ? agent.assignment : (agent.summary ?? agent.assignment)
    let firstLine = String(preview.prefix { !$0.isNewline })
    let lead = agent.background == true && agent.running ? "Background" : (agent.running ? nil : agent.statusLabel)

    return [lead, firstLine].compactMap { $0?.isEmpty == false ? $0 : nil }.joined(separator: " · ")
  }

  @ViewBuilder private var statusMark: some View {
    if agent.running {
      LoadingRing(size: .small, tint: Palette.named(agent.tone))
    } else if agent.blocked {
      Image(systemName: "exclamationmark.circle")
        .font(.system(size: 14, weight: .medium))
        .foregroundStyle(Palette.red)
    } else {
      Image(systemName: "checkmark")
        .font(.system(size: 13, weight: .bold))
        .foregroundStyle(Palette.accent)
    }
  }
}
