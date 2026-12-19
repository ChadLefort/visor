import SwiftUI
import VisorKit

struct ChecklistBar: View {
  let todos: [ConversationTodo]
  let agents: [StageAgent]
  @State private var open = false

  var body: some View {
    let done = todos.filter(\.done).count

    VStack(alignment: .leading, spacing: 0) {
      Button {
        DeskMotion.panel { open.toggle() }
      } label: {
        HStack(spacing: Space.xs) {
          Image(systemName: "chevron.right")
            .font(.system(size: 10, weight: .semibold))
            .rotationEffect(.degrees(open ? 90 : 0))
            .foregroundStyle(Palette.accent)
          Text("Checklist").foregroundStyle(Palette.accent)
          Text("· \(done) of \(todos.count) done").foregroundStyle(Palette.muted)
          Spacer(minLength: 0)
        }
        .font(.system(size: 14))
        .frame(minHeight: 36)
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityValue(open ? "Shown" : "Folded")

      if open {
        ForEach(todos) { todo in
          TodoLine(todo: todo, agents: agents.filter { $0.todo == todo.id }).drawerRow()
        }
      }
    }
    .padding(.horizontal, Space.xxs)
    .cardHairline()
  }
}
