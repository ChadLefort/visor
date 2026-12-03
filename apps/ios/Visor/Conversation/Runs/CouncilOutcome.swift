import SwiftUI
import VisorKit

struct CouncilOutcome: View {
  @Environment(ConversationModel.self) private var model
  let run: CouncilRun
  let branch: String
  @State private var choice = CouncilPick.Choice.plan
  @State private var worker: Int?

  var body: some View {
    if run.phase == .decide { pick }

    if let landed = run.landed(on: branch) { Text(landed).font(.footnote).foregroundStyle(Palette.muted) }
  }

  private var pick: some View {
    VStack(alignment: .leading, spacing: 10) {
      if run.decision?.state == "failed", let error = run.decision?.error {
        Text(error).font(.footnote).foregroundStyle(Palette.red)
      }

      HStack {
        Text("Apply to \(branch)").font(.subheadline).foregroundStyle(Palette.muted)
        Spacer()
        Picker("Apply to \(branch)", selection: $choice) {
          Text(CouncilPick.Choice.plan.label).tag(CouncilPick.Choice.plan)
          if !run.changedWorkers.isEmpty { Text(CouncilPick.Choice.worker.label).tag(CouncilPick.Choice.worker) }
          Text(CouncilPick.Choice.none.label).tag(CouncilPick.Choice.none)
        }
        .pickerStyle(.menu)
      }

      if choice == .worker {
        Picker(
          "Worker to apply",
          selection: Binding(get: { worker ?? run.changedWorkers.first?.number }, set: { worker = $0 })
        ) {
          ForEach(run.changedWorkers) { Text($0.title).tag(Optional($0.number)) }
        }
      }

      HStack {
        Text("Manual waits here.").font(.footnote).foregroundStyle(Palette.dim)
        Spacer()
        Button("Apply", action: apply).buttonStyle(.glassProminent).disabled(run.decision?.state == "running")
      }
    }
    .padding(12)
    .background(Palette.panelDark, in: .rect(cornerRadius: 12))
  }

  private func apply() {
    let pick = CouncilPick(choice, worker: worker ?? run.changedWorkers.first?.number)

    model.perform("Couldn't apply the \(run.council) council") { [key = model.key, id = run.id] in
      try await $0.applyCouncil(id, pick, in: key)
    }
  }
}

struct CouncilProposalCard: View {
  @Environment(ConversationModel.self) private var model
  let proposal: CouncilProposal
  @State private var dismissing = false

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      Label("Council: \(proposal.council)", systemImage: "person.3").font(.subheadline.weight(.semibold))
        .foregroundStyle(Palette.muted)

      Text(proposal.request).foregroundStyle(Palette.text)

      ForEach(proposal.problems, id: \.slot) { Text($0.problem).font(.footnote).foregroundStyle(Palette.red) }

      Text("Change the lineup in Visor on the desktop.").font(.footnote).foregroundStyle(Palette.dim)

      HStack {
        Button("Start \(proposal.workers) \(proposal.workers == 1 ? "worker" : "workers")") {
          model.perform("Couldn't start the \(proposal.council) council") { [key = model.key] in
            try await $0.startCouncil(proposal, in: key)
          }
        }
        .buttonStyle(.glassProminent)
        .disabled(!proposal.problems.isEmpty)

        Button("Dismiss") { dismissing = true }
          .buttonStyle(.glass)
          .confirmationDialog(
            "Dismiss the \(proposal.council) council?", isPresented: $dismissing, titleVisibility: .visible
          ) {
            Button("Dismiss", role: .destructive) {
              model.perform("Couldn't dismiss the \(proposal.council) council") { [key = model.key, id = proposal.id] in
                try await $0.dismissCouncil(id, in: key)
              }
            }
          }
      }
      .font(.subheadline.weight(.semibold))
    }
    .padding(14)
    .frame(maxWidth: .infinity, alignment: .leading)
    .panel(radius: 14)
  }
}
