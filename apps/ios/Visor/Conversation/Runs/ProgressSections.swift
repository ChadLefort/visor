import SwiftUI
import VisorKit

struct ProgressSections: View {
  @Environment(ConversationModel.self) private var model
  let addRun: () -> Void
  @State private var agent: StageAgent?

  var body: some View {
    let todos = model.todos
    let agents = model.helpers
    let runs = model.split?.runs ?? []

    VStack(alignment: .leading, spacing: 14) {
      if todos.isEmpty {
        Text("No checklist yet. Add one with /todo.").font(.subheadline).foregroundStyle(Palette.dim)
      }

      ForEach(todos) { todo in
        HStack(alignment: .top, spacing: 12) {
          Group {
            if todo.done {
              Image(systemName: "checkmark").foregroundStyle(Palette.teal)
            } else if todo.working {
              LoadingRing(size: .small)
            } else {
              Image(systemName: "square").foregroundStyle(Palette.dim)
            }
          }
          .frame(width: 22)

          VStack(alignment: .leading, spacing: 4) {
            Text(todo.subject)
              .strikethrough(todo.done)
              .foregroundStyle(todo.done ? Palette.dim : Palette.text)

            ForEach(agents.filter { $0.todo == todo.id }) { item in
              TodoAgent(agent: item)
            }
          }
        }
      }

      if !agents.isEmpty {
        Divider().overlay(Palette.borderSubtle)
        Label("Agents  \(agents.count)", systemImage: "person.2").font(.subheadline.weight(.semibold))
          .foregroundStyle(Palette.muted)

        ForEach(agents) { item in
          Button {
            agent = item
          } label: {
            AgentRow(agent: item)
          }.buttonStyle(.plain)
        }
      }

      if !runs.isEmpty {
        Divider().overlay(Palette.borderSubtle)
        Label("Runs  \(runs.count)", systemImage: "arrow.triangle.branch").font(.subheadline.weight(.semibold))
          .foregroundStyle(Palette.muted)

        RunRows(runs: runs, addRun: addRun)
      }

      if let run = model.council?.runs.last {
        CouncilSection(run: run, agents: model.agents) { agent = $0 }
      }
    }
    .sheet(item: $agent) { SubagentSheet(agent: $0) }
  }
}

struct RunRows: View {
  @Environment(ConversationModel.self) private var model
  let runs: [Run]
  let addRun: () -> Void
  @State private var combining: [Run] = []

  var body: some View {
    ForEach(runs) { RunRow(run: $0) }

    HStack(spacing: 8) {
      if let combinable = model.split?.combinableRuns, !combinable.isEmpty {
        Button("Combine into one stack", systemImage: "square.stack.3d.up") { combining = combinable }
      }

      Button("Add a run", systemImage: "plus", action: addRun)
    }
    .font(.footnote.weight(.semibold))
    .glassButton()
    .combinesRuns($combining)
  }
}

private struct RunRow: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  let run: Run
  @State private var carrying = false
  @State private var moving = false

  var body: some View {
    HStack(spacing: 10) {
      VStack(alignment: .leading, spacing: 2) {
        Text(run.title).font(.body).foregroundStyle(Palette.text).lineLimit(1)
        Text(
          [run.stage, run.stopsAfter.map { "stops after \($0.capitalized)" }, run.instance.map { "on \($0.name)" }]
            .compactMap { $0 }.joined(separator: " · ")
        )
        .font(.footnote).foregroundStyle(Palette.muted).lineLimit(1)
      }

      Spacer(minLength: 0)

      Text(run.stateLabel).font(.footnote.weight(.medium)).foregroundStyle(stateColor)

      if run.carryOn != nil {
        Button("Carry on") { carrying = true }.font(.footnote.weight(.semibold)).glassButton()
      }

      Menu {
        if run.instance == nil || run.instance?.machine.isEmpty == true {
          Button("Open", systemImage: "arrow.up.right.square") {
            app.path.append(.conversation(run.instance?.key ?? run.key))
          }
        }

        if run.active, !model.runPlaces(in: app).isEmpty {
          Button("Move to another instance", systemImage: "arrow.left.arrow.right") { moving = true }
        }

        if run.active {
          Button("Stop", systemImage: "stop.fill", role: .destructive) { app.stop(run.key) }
        }
      } label: {
        Image(systemName: "ellipsis").frame(width: 32, height: 32)
      }
      .sheet(isPresented: $moving) { MoveRunSheet(run: run) }
      .rowMenu("More")
    }
    .sheet(isPresented: $carrying) { CarryOnSheet(run: run) }
  }

  private var stateColor: Color {
    switch run.state {
    case .working: Palette.accent
    case .waiting: Palette.yellow
    case .failed, .stopped: Palette.red
    case .handedBack, .moved, .other: Palette.muted
    }
  }
}
