import SwiftUI
import VisorKit

struct AgentWork: View {
  @Environment(AppModel.self) private var app
  let item: ScheduledItem
  var start: ((NewChatRequest) -> Void)?
  @State private var scheduling = false
  @State private var editing: Cron?

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      if let start { StartChatButton(start: start) }

      ForEach(schedules) { cron in
        Button {
          editing = cron
        } label: {
          ScheduleChip(cron: cron)
        }
        .buttonStyle(.plain)
      }

      Button("Do on a schedule", systemImage: "clock") { scheduling = true }
    }
    .buttonStyle(BoardButtonStyle())
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Agent work")
    .sheet(isPresented: $scheduling) { MacCronEditor(scheduling: item).failureAlert() }
    .sheet(item: $editing) { MacCronEditor(cron: $0).failureAlert() }
  }

  private var schedules: [Cron] { (app.dashboard?.crons ?? []).filter { $0.covers(item.id) } }
}

private struct ScheduleChip: View {
  let cron: Cron

  var body: some View {
    HStack(spacing: Space.xs) {
      Image(systemName: "clock").foregroundStyle(Palette.muted)

      HStack(spacing: Space.xxs) {
        Text(cron.name).truncationMode(.tail)
        Text("· \(CronRow.next(cron, enabled: cron.nextRun != nil))")
          .foregroundStyle(Palette.muted)
          .layoutPriority(1)
      }
    }
    .lineLimit(1)
    .font(.desk(.body))
    .foregroundStyle(Palette.text)
    .padding(.horizontal, Space.sm)
    .frame(height: ControlHeight.regular)
    .rowHighlight(radius: ControlHeight.regular / 2)
    .overlay { Capsule().strokeBorder(Palette.border) }
    .contentShape(.capsule)
  }
}
