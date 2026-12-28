import SwiftUI
import VisorKit

struct CouncilProposalCard: View {
  @Environment(ConversationModel.self) private var model
  let proposal: CouncilProposal
  @State private var dismissing = false

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      Label("Council: \(proposal.council)", systemImage: "person.3").font(.subheadline.weight(.semibold))
        .foregroundStyle(Palette.muted)

      Text(proposal.lineup.modeLabel).font(.footnote).foregroundStyle(Palette.muted)

      Text(proposal.request).foregroundStyle(Palette.text)

      ForEach(proposal.problems, id: \.slot) { Text($0.problem).font(.footnote).foregroundStyle(Palette.red) }

      ForEach(Array(proposal.noteLines.enumerated()), id: \.offset) { _, line in
        Text(line).font(.footnote).foregroundStyle(Palette.muted)
      }

      Text("Change the lineup in Visor on the desktop.").font(.footnote).foregroundStyle(Palette.dim)

      HStack {
        Button(proposal.lineup.startLabel) {
          model.perform("Couldn't start the \(proposal.council) council") { [key = model.key] in
            try await $0.start(CouncilEdit(proposal), in: key)
          }
        }
        .glassButton(prominent: true)
        .disabled(!proposal.problems.isEmpty)

        Button("Dismiss") { dismissing = true }
          .glassButton()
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
