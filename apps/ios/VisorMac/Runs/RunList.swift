import SwiftUI
import VisorKit

struct RunList: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  let runs: [Run]
  @State private var workflows: RunWorkflows?
  @State private var carrying: Run?
  @State private var moving: Run?

  private var here: String? { model.instance?.url ?? app.group.link?.selfURL }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      ForEach(runs) { run in
        RunRow(
          run: run, place: place(of: run), stops: workflows?.stops(of: run), carryOn: { carrying = run },
          move: { moving = run })
      }
    }
    .task {
      guard model.instance == nil, let client = model.client else { return }

      workflows = try? await RunWorkflows.load(client)
    }
    .sheet(item: $carrying) { CarryOnSheet(run: $0) }
    .sheet(item: $moving) { MoveRunSheet(run: $0, here: here) }
  }

  private func place(of run: Run) -> LinkMember? {
    app.group.link?.members.first { $0.url == run.instance?.url ?? here }
  }
}

struct RunListActions: View {
  let split: Split?
  let combine: ([Run]) -> Void
  let addRun: () -> Void

  var body: some View {
    WrappingRow(spacing: Space.md) {
      Group {
        if let runs = split?.combinableRuns, !runs.isEmpty {
          Button("Combine into one stack", systemImage: "square.stack.3d.up") { combine(runs) }
        }

        Button("Add a run", systemImage: "plus", action: addRun)
      }
      .frame(height: 24)
    }
    .font(ChatFont.chip)
    .buttonStyle(QuietButtonStyle())
  }
}

private struct RunRow: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  let run: Run
  let place: LinkMember?
  let stops: RunStops?
  let carryOn: () -> Void
  let move: () -> Void

  private var detail: String {
    let elsewhere = run.project == model.ticket?.repository ? nil : run.project
    let project = elsewhere.flatMap { path in app.dashboard?.projects?.first { $0.path == path }?.name }

    return run.detail(project: project, place: place?.name ?? run.instance?.name, stops: stops)
  }

  private var page: Route? {
    guard let instance = run.instance else { return .conversation(run.key) }

    return place.flatMap { place in instance.key.map { .linked($0, place) } }
  }

  var body: some View {
    HStack(spacing: Space.xs) {
      Button {
        if let page { app.path.append(page) }
      } label: {
        HStack(spacing: Space.xs) {
          StatusIcon(status: run.status, question: run.state == .waiting, unseen: run.state == .handedBack)
            .hint(run.statusLabel)

          if let place { InstanceBadge(instance: place, size: 18) }

          VStack(alignment: .leading, spacing: 2) {
            Text(run.title).foregroundStyle(Palette.text)
            if !detail.isEmpty { Text(detail).font(.system(size: 12)).foregroundStyle(Palette.muted) }
            if let note = run.note { Text(note).font(.system(size: 12)).foregroundStyle(Palette.yellow) }
          }
          .lineLimit(2)
          .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.vertical, Space.xs)
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .disabled(page == nil)
      .accessibilityLabel([run.title, run.statusLabel, detail].filter { !$0.isEmpty }.joined(separator: ", "))
      .help(detail)

      Menu {
        actions
      } label: {
        Image(systemName: "ellipsis").frame(width: 28, height: 28)
      }
      .rowMenu("More for \(run.title)")
    }
    .rowHighlight(radius: Space.xs)
    .opacity(run.state == .moved ? 0.6 : 1)
    .itemActions { actions }
  }

  @ViewBuilder private var actions: some View {
    if let page { Button("Open", systemImage: "arrow.up.right.square") { app.path.append(page) } }

    if run.carryOn != nil { Button("Carry on", systemImage: "forward", action: carryOn) }

    if run.active, app.group.link?.linked == true {
      Button("Move to another instance", systemImage: "arrow.left.arrow.right", action: move)
    }

    if run.active {
      Divider()

      Button("Stop", systemImage: "stop.fill", role: .destructive) { app.stop(run.key) }
    }
  }
}
