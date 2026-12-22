import SwiftUI
import VisorKit

struct SplitBar: View {
  let split: Split
  let count: Int
  let open: () -> Void

  var body: some View {
    ProposalBar(
      title: split.chat ? "Runs ready to start" : "A split is ready to start",
      detail: count == 1 ? "1 part waits for you" : "\(count) parts wait for you", open: open)
  }
}

struct ProposalBar: View {
  let title: String
  let detail: String
  let open: () -> Void

  var body: some View {
    HStack {
      VStack(alignment: .leading, spacing: 2) {
        Text(title).font(ChatFont.subheadline.weight(.semibold))
        Text(detail).font(ChatFont.caption).foregroundStyle(Palette.muted)
      }

      Spacer()

      Button("Review", action: open).composerBarAction()
    }
    .composerBar()
  }
}

extension Split {
  static let chatNote = "This chat stays a chat. Each run stops where its line says and reports back here."

  var heading: String {
    chat
      ? "Start runs from this chat"
      : runs.isEmpty ? "Split into separate conversations" : "More runs for this split"
  }

  func startLabel(_ count: Int) -> String {
    if chat { return count == 1 ? "Start 1 run" : "Start \(count) runs" }

    if !runs.isEmpty { return "Start \(count) more" }

    return count == 1 ? "Start 1 conversation" : "Start \(count) conversations"
  }
}
