import SwiftUI
import VisorKit

struct CronRunsSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let cron: Cron

  var body: some View {
    DeskSheet(cron.title, subtitle: cron.scheduleText(), width: 620) {
      SheetScroll(height: 520) {
        if let prompt = cron.prompt, !prompt.isEmpty { MarkdownText(text: prompt) }

        ForEach(cron.notes, id: \.self) { note in
          HStack(spacing: Space.xs) {
            CronNoteMark(note: note).accessibilityHidden(true)
            Text(note.text).foregroundStyle(Palette.muted)
          }
        }

        ConnectorPart("Runs") {
          let runs = cron.runs ?? []

          if runs.isEmpty { Text("No runs yet.").foregroundStyle(Palette.dim) }

          VStack(alignment: .leading, spacing: Space.sm) {
            ForEach(Array(runs.enumerated()), id: \.offset) { _, run in row(run) }
          }
        }
      }
    } actions: {
      CronRunButton(cron: cron)
    }
  }

  private func row(_ run: CronRun) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: Space.sm) {
      DaySwatch(state: run.mark).frame(width: 12, height: 12).accessibilityHidden(true)

      VStack(alignment: .leading, spacing: 3) {
        Text(run.manual == true ? "\(run.label) by you" : run.label)
          .foregroundStyle(run.failed ? Palette.red : Palette.text)

        if let error = run.error {
          Text(error).font(.desk(.body)).foregroundStyle(Palette.muted).textSelection(.enabled)
            .fixedSize(horizontal: false, vertical: true)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)

      Text(BotTime.text(run.at)).foregroundStyle(Palette.dim).monospacedDigit()

      if let chat = run.chat {
        Button("Open chat") {
          dismiss()
          app.showConversation(chat)
        }
        .cardAction()
      }
    }
  }
}
