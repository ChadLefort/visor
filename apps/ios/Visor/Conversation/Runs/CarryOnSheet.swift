import SwiftUI
import VisorKit

struct CarryOnSheet: View {
  @Environment(ConversationModel.self) private var model
  private let dismiss = DetailDismiss()
  let run: Run
  @State private var chosen: String?
  @State private var submission = Submission()

  private var later: [TicketStage] { run.carryOn ?? [] }

  private var stage: TicketStage? {
    later.first { $0.id == chosen } ?? later.last
  }

  var body: some View {
    List {
      Section {
        if later.isEmpty {
          Text("It stopped after its workflow's last stage.").foregroundStyle(Palette.muted)
        } else {
          Picker("Carry on to", selection: Binding(get: { stage?.id ?? "" }, set: { chosen = $0 })) {
            ForEach(later) { Text($0.name).tag($0.id) }
          }
          .pickerStyle(.inline)
          .labelsHidden()
        }
      } header: {
        Text("It picks up in the same worktree and stops after the stage you choose.").textCase(nil)
      } footer: {
        if let problem = submission.problem { Text(problem).foregroundStyle(Palette.red) }
      }
      .listRowBackground(Palette.panel)
    }
    .listScreen()
    .sheetAction(stage.map { "Carry on to \($0.name)" }, disabled: submission.sending) {
      if let stage { carryOn(to: stage.id) }
    }
    .detailChrome("Carry on \(run.title)")
  }

  private func carryOn(to stage: String) {
    guard let client = model.client else { return }

    let (carried, key) = (run.key, model.key)

    submission.run {
      try await client.carryOn(carried, of: key, to: stage)
      dismiss()
    }
  }
}
