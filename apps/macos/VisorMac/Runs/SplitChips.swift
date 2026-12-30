import SwiftUI
import VisorKit

struct SplitChips: View {
  let editing: SplitLineEditing
  let stop: SplitStops?
  let members: [LinkMember]
  let places: SplitPlaces

  private var line: SplitLine { editing.line }

  var body: some View {
    WrappingRow(spacing: 6) {
      ChoiceChip(title: "Project", symbol: "folder", name: editing.projectName) { editing.projectPicker }

      ChoiceChip(title: "Workflow", symbol: "point.3.connected.trianglepath.dotted", name: editing.workflowName) {
        editing.workflowPicker
      }

      if let stop {
        ChoiceChip(title: "Stops after", symbol: "flag", name: "Stops after \(stop.name)") {
          Picker("Stops after", selection: Binding(get: { stop.at }, set: { editing.set(\.stopsAfter, $0) })) {
            ForEach(stop.stages) { Text($0.name).tag($0.id) }
          }
        }
      }

      ModelChips(model: line.model, unset: "This conversation's model") { editing.set(\.model, $0) }

      if !members.isEmpty { instanceChip }
    }
    .buttonStyle(.plain)
  }

  private var instanceChip: some View {
    let chosen = members.first { $0.url == line.instance }

    return Menu {
      editing.instanceToggles(members, places: places)
    } label: {
      if let chosen {
        HStack(spacing: 6) {
          InstanceBadge(instance: chosen, size: 16)
          Text(chosen.name).font(ChatFont.chip).foregroundStyle(Palette.muted).lineLimit(1)
          ChipChevron()
        }
        .chip()
      } else {
        ChipFace(symbol: "display", name: "This instance")
      }
    }
    .boardPopUp()
    .accessibilityLabel("Instance")
  }
}

struct SplitStops {
  let stages: [TicketStage]
  let at: String
  let opensPullRequest: Bool

  var name: String { stages.first { $0.id == at }?.name ?? at }

  init?(_ line: SplitLine, workflow: RunWorkflows.Workflow?) {
    guard let workflow, let at = line.stopsAfter ?? workflow.defaultStop else { return nil }

    stages = workflow.stops
    self.at = at
    opensPullRequest = workflow.opensPullRequest(at)
  }
}
