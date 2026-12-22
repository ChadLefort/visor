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
      if let start {
        HStack(spacing: Space.xs) {
          StartChatButton(start: start)
          moreWays
        }
      }

      ForEach(schedules) { cron in
        Button {
          editing = cron
        } label: {
          ScheduleChip(cron: cron)
        }
        .buttonStyle(.plain)
      }

      if start == nil { schedule }
    }
    .buttonStyle(BoardButtonStyle())
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Agent work")
    .sheet(isPresented: $scheduling) { MacCronEditor(scheduling: item).failureAlert() }
    .sheet(item: $editing) { MacCronEditor(cron: $0).failureAlert() }
  }

  private var schedules: [Cron] { (app.dashboard?.crons ?? []).filter { $0.covers(item.id) } }

  private var schedule: some View {
    Button("Do on a schedule", systemImage: "clock") { scheduling = true }
  }

  private var moreWays: some View {
    Menu {
      schedule
    } label: {
      Image(systemName: "ellipsis")
    }
    .menuStyle(.button)
    .menuIndicator(.hidden)
    .fixedSize()
    .accessibilityLabel("More ways to do it")
    .hint("More ways to do it")
  }
}

private struct ScheduleChip: View {
  let cron: Cron

  var body: some View {
    HStack(spacing: Space.xs) {
      Image(systemName: "clock").foregroundStyle(Palette.muted)

      HStack(spacing: Space.xxs) {
        Text(cron.title).truncationMode(.tail)
        Text("· \(cron.finished ? "Done" : CronRow.next(cron, enabled: cron.nextRun != nil))")
          .foregroundStyle(Palette.muted)
          .layoutPriority(1)
      }
    }
    .lineLimit(1)
    .font(.system(size: 13.5))
    .foregroundStyle(Palette.text)
    .padding(.horizontal, Space.sm)
    .frame(height: 32)
    .rowHighlight(radius: 16)
    .overlay { Capsule().strokeBorder(Palette.border) }
    .contentShape(.capsule)
  }
}
