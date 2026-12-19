import SwiftUI
import VisorKit

struct ProgressTree: View {
  let todos: [ConversationTodo]
  let agents: [StageAgent]

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      ForEach(todos) { todo in
        ProgressTodo(todo: todo, agents: agents.filter { $0.todo == todo.id })
          .padding(.leading, 12)
          .overlay(alignment: .topLeading) { TreeMark(last: todo.id == todos.last?.id) }
      }
    }
    .padding(.leading, 14)
  }
}

struct FoldedDone: View {
  let todos: [ConversationTodo]
  let agents: [StageAgent]
  @State private var shown = false

  var body: some View {
    Button {
      DeskMotion.panel { shown.toggle() }
    } label: {
      HStack(spacing: 7) {
        Image(systemName: "chevron.right")
          .font(.system(size: 10, weight: .semibold))
          .rotationEffect(.degrees(shown ? 90 : 0))
        Text("\(todos.count) done")
      }
      .foregroundStyle(Palette.muted)
      .padding(.leading, 20)
      .frame(maxWidth: .infinity, minHeight: 34, alignment: .leading)
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityValue(shown ? "Shown" : "Folded")

    if shown { ProgressTree(todos: todos, agents: agents) }
  }
}

private struct TreeMark: View {
  private static let elbow: CGFloat = 17
  let last: Bool

  var body: some View {
    ZStack(alignment: .topLeading) {
      Rectangle().fill(Palette.border).frame(width: 1, height: last ? Self.elbow : nil)
      Rectangle().fill(Palette.border).frame(width: 10, height: 1).offset(y: Self.elbow)
    }
    .frame(maxHeight: .infinity, alignment: .top)
    .accessibilityHidden(true)
  }
}

private struct ProgressTodo: View {
  let todo: ConversationTodo
  let agents: [StageAgent]
  @Environment(\.openAgent) private var openAgent
  @State private var expanded = false

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if todo.detail != nil {
        Button {
          DeskMotion.panel { expanded.toggle() }
        } label: {
          line.contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityValue(expanded ? "Expanded" : "Collapsed")
      } else {
        line
      }

      if expanded, let detail = todo.detail {
        Text(RunDetails.inline(detail))
          .foregroundStyle(Palette.muted)
          .textSelection(.enabled)
          .padding(.leading, 21)
          .padding(.top, Space.xxs)
          .padding(.bottom, Space.xs)
      }
    }
  }

  private var line: some View {
    HStack(spacing: 7) {
      Image(systemName: symbol).font(.system(size: 13)).foregroundStyle(tint).frame(width: 14).accessibilityHidden(true)

      if todo.id.hasPrefix("owner-") {
        Text("You")
          .font(.system(size: 12))
          .foregroundStyle(Palette.muted)
          .padding(.horizontal, 6)
          .background(Palette.panelLight, in: .capsule)
      }

      Text(todo.subject)
        .foregroundStyle(todo.done ? Palette.muted : todo.working ? Palette.blue : Palette.text)
        .lineLimit(1)
        .accessibilityLabel("\(todo.subject): \(todo.status.replacingOccurrences(of: "_", with: " "))")
        .frame(maxWidth: .infinity, alignment: .leading)

      ForEach(agents) { agent in
        Button {
          openAgent(agent)
        } label: {
          TodoAgent(agent: agent)
        }
        .buttonStyle(.plain)
        .help("Open \(agent.name)")
      }

      if todo.detail != nil {
        Image(systemName: "chevron.right")
          .font(.system(size: 10, weight: .semibold))
          .foregroundStyle(Palette.muted)
          .rotationEffect(.degrees(expanded ? 90 : 0))
      }
    }
    .padding(.vertical, 3)
    .frame(minHeight: 34)
  }

  private var symbol: String { todo.done ? "checkmark.circle" : todo.working ? "smallcircle.filled.circle" : "circle" }

  private var tint: Color { todo.done ? Palette.teal : todo.working ? Palette.yellow : Palette.muted }
}
