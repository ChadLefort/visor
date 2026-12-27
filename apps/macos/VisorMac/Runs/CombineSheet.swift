import SwiftUI
import VisorKit

struct CombineSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  @Environment(\.dismiss) private var dismiss
  let runs: [Run]
  @State private var unticked: Set<String> = []
  @State private var stopsAfter: String?
  @State private var workflow: RunWorkflows.Workflow?
  @State private var submission = Submission()

  private var ticked: [String] { runs.map(\.key).filter { !unticked.contains($0) } }

  var body: some View {
    ConfirmSheet(
      title: "Combine into one stack", confirm: "Combine", pending: "Combining…", submission: submission,
      ready: ticked.count > 1, action: combine
    ) {
      SheetField(label: "Branches to stack, in this order") {
        SheetScroll {
          ForEach(runs) { run in
            Toggle(isOn: ticking(run.key)) {
              VStack(alignment: .leading, spacing: 2) {
                Text(run.title).lineLimit(2)

                if let branch = run.branch {
                  Text(branch).font(.mono(.caption)).foregroundStyle(Palette.muted).lineLimit(1).truncationMode(.middle)
                }
              }
            }
            .toggleStyle(BoardCheckStyle())
          }
        }
      }

      if let workflow, let stop = stopsAfter ?? workflow.defaultStop {
        SheetField(label: "Stops after") {
          ChoiceChip(
            title: "Stops after", symbol: "flag", name: workflow.stops.first { $0.id == stop }?.name ?? stop
          ) {
            Picker("Stops after", selection: Binding(get: { stop }, set: { stopsAfter = $0 })) {
              ForEach(workflow.stops) { Text($0.name).tag($0.id) }
            }
          }
        }
      }
    }
    .task { await loadWorkflow() }
  }

  private func ticking(_ key: String) -> Binding<Bool> {
    Binding(
      get: { !unticked.contains(key) },
      set: { if $0 { unticked.remove(key) } else { unticked.insert(key) } })
  }

  private func loadWorkflow() async {
    guard model.instance == nil, let client = model.client else { return }

    let project = runs.first?.project ?? model.ticket?.repository
    let chosen = app.dashboard?.projects?.first { $0.path == project }?.workflow

    workflow = try? await RunWorkflows.load(client).workflow(chosen)
  }

  private func combine() {
    guard let client = model.client else { return }

    let (keys, stage, key) = (ticked, stopsAfter, model.key)

    submission.run {
      try await client.combineRuns(keys, of: key, stopsAfter: stage)
      dismiss()
    }
  }
}
