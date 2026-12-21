import SwiftUI
import VisorKit

struct RunProgress: View {
  let snapshot: ConversationSnapshot
  let addRun: () -> Void
  @Environment(\.openAgent) private var openAgent
  @State private var combining: [Run] = []

  var body: some View {
    let todos = snapshot.todos ?? []
    let agents = snapshot.helpers
    let runs = snapshot.split?.runs ?? []

    if !agents.isEmpty {
      DetailsSection("Subagents", symbol: "person.2") {
        Text(agents.contains(where: \.running) ? "\(agents.filter(\.running).count) working" : "\(agents.count)")
          .foregroundStyle(Palette.dim)
      } content: {
        ForEach(agents) { item in
          Button {
            openAgent(item)
          } label: {
            AgentLine(agent: item, open: openAgent.shown == item.id)
          }
          .accessibilityLabel("Open \(item.name): \(item.statusLabel). \(item.assignment)")
          .itemActions {
            Button("Open", systemImage: "sidebar.right") { openAgent(item) }
            Button("Copy Assignment", systemImage: "doc.on.doc") { Clipboard.copy(item.assignment) }

            if let summary = item.summary {
              Button("Copy Result", systemImage: "doc.on.clipboard") { Clipboard.copy(summary) }
            }
          }
        }
      }
    }

    if !todos.isEmpty { Checklist(todos: todos, agents: agents) }

    if !runs.isEmpty {
      DetailsSection("Runs", symbol: "square.stack.3d.up") {
        Text("\(runs.count)").foregroundStyle(Palette.dim)
      } content: {
        VStack(alignment: .leading, spacing: 0) {
          ForEach(runs) { RunRow(run: $0).padding(.vertical, Space.xs).drawerRow() }

          HStack(spacing: Space.xs) {
            if let combinable = snapshot.split?.combinableRuns, !combinable.isEmpty {
              Button("Combine into one stack", systemImage: "square.stack.3d.up") { combining = combinable }
            }

            Button("Add a run", systemImage: "plus", action: addRun)
          }
          .buttonStyle(BoardButtonStyle())
          .padding(.top, Space.xs)
        }
      }
      .combinesRuns($combining)
    }

    if let run = snapshot.council?.runs.last {
      CouncilSection(run: run, agents: snapshot.agents ?? []) { openAgent($0) }
    }
  }
}

struct Checklist: View {
  @Environment(ConversationModel.self) private var model
  let todos: [ConversationTodo]
  let agents: [StageAgent]
  @State private var showsDone = false
  @State private var adding = ""
  @FocusState private var addingFocused: Bool

  var body: some View {
    let done = todos.filter(\.done)
    let open = todos.filter(\.working) + todos.filter { !$0.done && !$0.working }

    DetailsSection("Checklist", symbol: "checklist") {
      Text("\(done.count) of \(todos.count) done").foregroundStyle(Palette.dim)
    } content: {
      Capsule().fill(Palette.borderSubtle).frame(height: 4)
        .overlay(alignment: .leading) {
          GeometryReader { track in
            Capsule().fill(Palette.accent).frame(width: track.size.width * Double(done.count) / Double(todos.count))
          }
        }
        .padding(.bottom, Space.sm)
        .accessibilityElement()
        .accessibilityLabel("Checklist progress")
        .accessibilityValue("\(done.count) of \(todos.count) done")

      ForEach(open.isEmpty ? done : open) { row($0) }

      if !open.isEmpty, !done.isEmpty {
        Button {
          DeskMotion.panel { showsDone.toggle() }
        } label: {
          HStack(spacing: Space.sm) {
            Image(systemName: "chevron.right")
              .font(.system(size: 10, weight: .semibold))
              .rotationEffect(.degrees(showsDone ? 90 : 0))
              .frame(width: TodoLine.mark)
            Text("\(done.count) done")
            Spacer(minLength: 0)
          }
          .foregroundStyle(Palette.muted)
          .contentShape(.rect)
        }
        .accessibilityValue(showsDone ? "Shown" : "Folded")
        .drawerRow()

        if showsDone { ForEach(done) { row($0) } }
      }

      HStack(spacing: Space.sm) {
        Image(systemName: "plus").font(.system(size: 11, weight: .semibold)).foregroundStyle(Palette.accent)
          .frame(width: TodoLine.mark)
        TextField("Add an item", text: $adding)
          .textFieldStyle(.plain)
          .focused($addingFocused)
          .onSubmit(add)
      }
      .padding(.horizontal, Space.xs)
      .frame(maxWidth: .infinity, minHeight: 38, alignment: .leading)
      .vimFieldChrome(focused: addingFocused, in: RoundedRectangle(cornerRadius: Space.xs, style: .continuous))
      .padding(.horizontal, -Space.xs)
      .cardHairline()
      .help("Adds an item to this conversation's checklist, as /todo does")
    }
  }

  private func row(_ todo: ConversationTodo) -> some View {
    TodoLine(todo: todo, agents: agents.filter { $0.todo == todo.id })
      .drawerRow()
      .itemActions { Button("Copy", systemImage: "doc.on.doc") { Clipboard.copy(todo.subject) } }
  }

  private func add() {
    let subject = adding.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !subject.isEmpty else { return }

    model.addTodo(subject)
    adding = ""
  }
}

struct TodoLine: View {
  static let mark: CGFloat = 16
  let todo: ConversationTodo
  let agents: [StageAgent]
  @Environment(\.openAgent) private var openAgent
  @State private var expanded = false

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      if todo.detail != nil {
        Button {
          DeskMotion.panel { expanded.toggle() }
        } label: {
          line.contentShape(.rect)
        }
        .accessibilityValue(expanded ? "Expanded" : "Collapsed")
      } else {
        line
      }

      if expanded, let detail = todo.detail {
        Text(RunDetails.inline(detail))
          .font(.system(size: 12.5))
          .lineSpacing(2)
          .foregroundStyle(Palette.muted)
          .textSelection(.enabled)
          .padding(.leading, Self.mark + Space.sm)
      }

      if !agents.isEmpty {
        HStack(spacing: Space.xs) {
          ForEach(agents) { agent in
            Button {
              openAgent(agent)
            } label: {
              TodoAgent(agent: agent)
            }
            .help("Open \(agent.name)")
          }
        }
        .padding(.leading, Self.mark + Space.sm)
      }
    }
    .padding(.vertical, Space.sm)
    .accessibilityElement(children: .contain)
  }

  private var line: some View {
    HStack(spacing: Space.sm) {
      box

      if todo.id.hasPrefix("owner-") {
        Text("You")
          .font(.system(size: 11, weight: .semibold))
          .foregroundStyle(Palette.accent)
          .padding(.horizontal, Space.xs - 2)
          .frame(height: 18)
          .background(Palette.accent.opacity(0.14), in: .capsule)
      }

      Text(todo.subject)
        .lineSpacing(2)
        .foregroundStyle(todo.done ? Palette.muted : Palette.text)
        .frame(maxWidth: .infinity, alignment: .leading)

      if todo.detail != nil {
        Image(systemName: "chevron.right")
          .font(.system(size: 10, weight: .semibold))
          .foregroundStyle(Palette.dim)
          .rotationEffect(.degrees(expanded ? 90 : 0))
      }
    }
    .accessibilityElement(children: .combine)
    .accessibilityLabel("\(todo.subject): \(todo.status.replacingOccurrences(of: "_", with: " "))")
  }

  @ViewBuilder private var box: some View {
    let shape = RoundedRectangle(cornerRadius: 4, style: .continuous)

    Group {
      if todo.done {
        Image(systemName: "checkmark")
          .font(.system(size: 9.5, weight: .heavy))
          .foregroundStyle(Palette.onAccent)
          .frame(width: Self.mark, height: Self.mark)
          .background(Palette.accent, in: shape)
      } else if todo.working {
        LoadingRing(size: .mini).frame(width: Self.mark, height: Self.mark)
      } else {
        shape.strokeBorder(Palette.text.opacity(0.28), lineWidth: 1.5).frame(width: Self.mark, height: Self.mark)
      }
    }
    .accessibilityHidden(true)
  }
}

struct AgentLine: View {
  let agent: StageAgent
  let open: Bool

  var body: some View {
    HStack(spacing: Space.sm) {
      Group {
        if agent.running {
          LoadingRing(size: .mini, tint: Palette.named(agent.tone))
        } else {
          SubagentIcon(icon: agent.icon, role: agent.role, color: agent.color, size: 15)
        }
      }
      .frame(width: TodoLine.mark)

      VStack(alignment: .leading, spacing: 2) {
        Text(agent.name).foregroundStyle(Palette.text).lineLimit(1)
        Text(agent.assignment).font(.system(size: 12)).foregroundStyle(Palette.dim).lineLimit(1)
      }
      .frame(maxWidth: .infinity, alignment: .leading)

      Text(status).font(.system(size: 12)).foregroundStyle(statusColor).lineLimit(1).fixedSize()

      Image(systemName: "chevron.right").font(.system(size: 10, weight: .semibold)).foregroundStyle(Palette.muted)
    }
    .padding(.horizontal, Space.sm)
    .padding(.vertical, Space.xs)
    .frame(minHeight: Space.rowHeight)
    .background(open ? Palette.accent.opacity(0.14) : .clear)
    .rowHighlight()
    .padding(.horizontal, -Space.sm)
    .overlay(alignment: .top) { Rectangle().fill(Palette.text.opacity(0.05)).frame(height: 1) }
  }

  private var status: String { agent.background == true && agent.running ? "Working in background" : agent.statusLabel }

  private var statusColor: Color { agent.blocked ? Palette.red : agent.running ? Palette.accent : Palette.muted }
}
