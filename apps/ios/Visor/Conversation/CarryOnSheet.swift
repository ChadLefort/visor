import SwiftUI
import VisorKit

struct CarryOnSheet: View {
  @Environment(ConversationModel.self) private var model
  @Environment(\.dismiss) private var dismiss
  let run: Run
  @State private var later: [TicketStage]?
  @State private var loaded = false
  @State private var chosen: String?
  @State private var sending = false
  @State private var problem: String?

  private var stage: TicketStage? {
    later?.first { $0.id == chosen } ?? later?.last
  }

  var body: some View {
    NavigationStack {
      List {
        Section {
          if let later, !later.isEmpty {
            Picker("Carry on to", selection: Binding(get: { stage?.id ?? "" }, set: { chosen = $0 })) {
              ForEach(later) { Text($0.name).tag($0.id) }
            }
            .pickerStyle(.inline)
            .labelsHidden()
          } else if later != nil {
            Text("It stopped after its workflow's last stage.").foregroundStyle(Palette.muted)
          } else if loaded && problem == nil {
            Text("This phone can't read the stages of that run's workflow.").foregroundStyle(Palette.muted)
          } else if !loaded {
            ProgressView()
          }
        } header: {
          Text("It picks up in the same worktree and stops after the stage you choose.").textCase(nil)
        } footer: {
          if let problem { Text(problem).foregroundStyle(Palette.red) }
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
          .disabled(sending)
          .padding(16)
        }
      }
    }
    .presentationDetents([.medium, .large])
    .task {
      guard let client = model.client else { return }

      do {
        later = try await RunWorkflows.load(client).laterStages(run.workflow, after: run.stoppedAfter ?? "")
      } catch {
        problem = error.localizedDescription
      }

      loaded = true
    }
  }

  private func carryOn(to stage: String) {
    guard let client = model.client else { return }

    sending = true
    problem = nil
    Task {
      do {
        try await client.carryOn(run.key, of: model.key, to: stage)
        dismiss()
      } catch {
        problem = error.localizedDescription
      }

      sending = false
    }
  }
}
