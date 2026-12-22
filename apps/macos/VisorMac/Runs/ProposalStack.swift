import SwiftUI
import VisorKit

struct ProposalStack: View {
  private enum Kind { case split, council }

  let model: ConversationModel
  @State private var opened: Kind?

  private var split: Split? { model.instance == nil ? model.snapshot?.split : nil }
  private var parts: Int { split?.proposal?.lines.count ?? 0 }
  private var council: CouncilProposal? { model.snapshot?.council?.proposal }

  private var shown: Kind? {
    switch opened {
    case .split where parts > 0: .split
    case .council where council != nil: .council
    default: nil
    }
  }

  var body: some View {
    Group {
      if let split, parts > 0, shown != .council {
        if shown == .split {
          SplitCard(split: split) { open(nil) }.transition(.opacity)
        } else {
          SplitBar(split: split, count: parts) { open(.split) }
        }
      }

      if let council, shown != .split {
        if shown == .council {
          CouncilCard(proposal: council) { open(nil) }.id(council.id).transition(.opacity)
        } else {
          ProposalBar(title: "A council is ready to start", detail: council.lineup.summary) { open(.council) }
        }
      }
    }
  }

  private func open(_ kind: Kind?) { withAnimation(DeskMotion.enter) { opened = kind } }
}

extension CouncilLineup {
  fileprivate var summary: String {
    let (workers, reviewers) = (total(.workers), total(.reviewers))

    return
      "\(workers) \(workers == 1 ? "worker" : "workers") and \(reviewers) \(reviewers == 1 ? "reviewer" : "reviewers")"
  }
}
