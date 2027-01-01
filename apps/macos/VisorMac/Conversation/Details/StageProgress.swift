import SwiftUI
import VisorKit

struct StageProgress: View {
  let ticket: Ticket

  var body: some View {
    let steps = ticket.stageSteps

    DetailsSection("Progress") {
      Text("\(steps.filter(\.passed).count) of \(steps.count)").foregroundStyle(Palette.dim)
    } content: {
      VStack(alignment: .leading, spacing: 0) {
        StageList(ticket: ticket)

        if let next {
          Text(next).font(.desk(.note)).foregroundStyle(Palette.dim).lineSpacing(2).padding(.top, Space.sm)
        }
      }
    }
  }

  private var next: String? {
    guard ticket.status == .running, let index = ticket.stageIndex, ticket.stages.indices.contains(index + 1)
    else { return nil }

    let coming = ticket.stages[index + 1].name

    return ticket.mode == .auto
      ? "\(coming) starts on its own when \(ticket.stageName) finishes."
      : "\(coming) waits for your approval when \(ticket.stageName) finishes."
  }
}
