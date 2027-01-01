import SwiftUI
import VisorKit

struct StageSummary: View {
  let ticket: Ticket

  var body: some View {
    WrappingRow(spacing: Space.sm) {
      ForEach(ticket.stageSteps) { step in
        HStack(spacing: Space.xxs) {
          if step.passed {
            Image(systemName: "checkmark").font(.system(size: 10, weight: .semibold)).foregroundStyle(Palette.green)
          } else if step.isCurrent, ticket.status == .running {
            LoadingRing(size: .mini)
          }

          Text(step.stage.name)
            .fontWeight(step.isCurrent ? .semibold : .regular)
            .foregroundStyle(step.isCurrent ? Palette.text : step.passed ? Palette.muted : Palette.dim)
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(step.isCurrent ? .isSelected : [])
      }
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Stages")
  }
}
