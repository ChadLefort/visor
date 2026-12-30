import SwiftUI
import VisorKit

struct RunStepsRow: View {
  @Environment(ConversationModel.self) private var model
  @Environment(TranscriptRowState.self) private var rows
  let run: TimelineRun

  private var key: String { "run:\(run.id)" }

  var body: some View {
    let open = rows.isOpen(key)
    let live = run.calls.contains { $0.live != nil }
    let working = !run.ended && (live || model.working && !model.hasPartial)

    VStack(alignment: .leading, spacing: 18) {
      RowFoldButton(key: key) {
        HStack(spacing: 10) {
          if working {
            LoadingRing(size: .small)
          } else {
            Image(systemName: "list.bullet.indent").foregroundStyle(Palette.dim)
          }

          Text(working ? Timeline.workingSummary(run.calls) : Timeline.runSteps)
            .font(ProseLook.tool)
            .foregroundStyle(open ? Palette.text : Palette.muted)
            .lineLimit(1)

          Spacer(minLength: 0)

          Image(systemName: "chevron.right")
            .font(ChatFont.caption.weight(.semibold))
            .foregroundStyle(Palette.dim)
            .rotationEffect(.degrees(open ? 90 : 0))
        }
        .toolBatchHeader()
      }
      .underAssistant()
      .padding(.leading, -ToolBatchView.inset)

      if open { ForEach(run.items) { TimelineRow(item: $0) } }
    }
  }

}
