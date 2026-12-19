import SwiftUI
import VisorKit

struct ChecklistBar: View {
  let todos: [ConversationTodo]
  let agents: [StageAgent]
  let pane: CGFloat

  var body: some View {
    ProgressSection(label: "Checklist", active: open.map(\.id), pane: pane) {
      Text("Checklist")
      Text("· \(done.count) of \(todos.count) done").foregroundStyle(Palette.muted)
    } content: {
      ProgressTree(todos: open.isEmpty ? done : open, agents: agents)

      if !open.isEmpty, !done.isEmpty { FoldedDone(todos: done, agents: agents) }
    }
  }

  private var done: [ConversationTodo] { todos.filter(\.done) }

  private var open: [ConversationTodo] { todos.filter(\.working) + todos.filter { !$0.done && !$0.working } }
}

struct AgentsBar: View {
  let agents: [StageAgent]
  let pane: CGFloat
  @Environment(\.openAgent) private var openAgent

  var body: some View {
    ProgressSection(label: "Agents", active: agents.filter(\.running).map(\.id), pane: pane) {
      Text("Agents")
      Text("· \(agents.filter(\.running).count) working").foregroundStyle(Palette.muted)
    } content: {
      ForEach(agents) { agent in
        Button {
          openAgent(agent)
        } label: {
          AgentProgressLine(agent: agent).contentShape(.rect)
        }
        .buttonStyle(.plain)
        .help("Open \(agent.name)")
        .drawerRow()
      }
    }
  }
}

private struct AgentProgressLine: View {
  let agent: StageAgent

  var body: some View {
    HStack(spacing: Space.sm) {
      Group {
        if agent.running {
          LoadingRing(size: .mini, tint: Palette.named(agent.tone))
        } else {
          Image(systemName: agent.blocked ? "exclamationmark.circle" : "checkmark")
            .foregroundStyle(agent.blocked ? Palette.red : Palette.accent)
        }
      }
      .font(.system(size: 12, weight: .semibold))
      .frame(width: TodoLine.mark)

      TodoAgent(agent: agent).fixedSize()

      AgentRuntime(agent: agent).font(.mono(12)).foregroundStyle(Palette.dim).fixedSize()

      Text(agent.assignment).foregroundStyle(Palette.muted).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)

      Text(agent.background == true && agent.running ? "Working in background" : agent.statusLabel)
        .foregroundStyle(Palette.dim)
        .fixedSize()

      Image(systemName: "chevron.right").font(.system(size: 10, weight: .semibold)).foregroundStyle(Palette.dim)
    }
    .font(.system(size: 13))
    .padding(.vertical, Space.sm)
  }
}
