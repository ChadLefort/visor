import SwiftUI
import VisorKit

struct CarryOnSheet: View {
  @Environment(ConversationModel.self) private var model
  @Environment(\.dismiss) private var dismiss
  let run: Run
  @State private var chosen: String?
  @State private var submission = Submission()

  private var later: [TicketStage] { run.carryOn ?? [] }

  private var stage: TicketStage? {
    later.first { $0.id == chosen } ?? later.last
  }

  var body: some View {
    NavigationStack {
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
      .navigationTitle("Carry on \(run.title)")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
      }
      .safeAreaInset(edge: .bottom) {
        if let stage {
          Button {
            carryOn(to: stage.id)
          } label: {
            Text("Carry on to \(stage.name)").fontWeight(.semibold).frame(maxWidth: .infinity)
          }
          .buttonStyle(.glassProminent)
          .foregroundStyle(Palette.onAccent)
          .controlSize(.large)
          .disabled(submission.sending)
          .padding(16)
        }
      }
    }
    .presentationDetents([.medium, .large])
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
