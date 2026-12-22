import SwiftUI
import VisorKit

struct CarryOnSheet: View {
  @Environment(ConversationModel.self) private var model
  @Environment(\.dismiss) private var dismiss
  let run: Run
  @State private var chosen: String?
  @State private var submission = Submission()

  private var later: [TicketStage] { run.carryOn ?? [] }
  private var stage: TicketStage? { later.first { $0.id == chosen } ?? later.last }

  var body: some View {
    ConfirmSheet(
      title: "Carry on \(run.title)", confirm: "Carry on", pending: "Carrying on…", submission: submission,
      ready: stage != nil, action: carryOn
    ) {
      if let stage {
        SheetField(label: "Carry on to") {
          ChoiceChip(title: "Carry on to", symbol: "forward", name: stage.name) {
            Picker("Carry on to", selection: Binding(get: { stage.id }, set: { chosen = $0 })) {
              ForEach(later) { Text($0.name).tag($0.id) }
            }
          }
        }
      } else {
        Text("It stopped after its workflow's last stage.").foregroundStyle(Palette.muted)
      }
    }
  }

  private func carryOn() {
    guard let client = model.client, let stage = stage?.id else { return }

    let (carried, key) = (run.key, model.key)

    submission.run {
      try await client.carryOn(carried, of: key, to: stage)
      dismiss()
    }
  }
}
