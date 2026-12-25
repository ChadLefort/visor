import SwiftUI
import VisorKit

struct ApprovalBar: View {
  let ticket: Ticket
  let approve: () -> Void
  @State private var approved = 0

  var body: some View {
    HStack {
      VStack(alignment: .leading, spacing: 2) {
        Text("\(ticket.stageName) is ready to start").font(ChatFont.subheadline.weight(.semibold))
        Text(ticket.statusLine).font(ChatFont.caption).foregroundStyle(Palette.muted)
      }

      Spacer()

      Button("Approve") {
        approved += 1
        approve()
      }
      .sensoryFeedback(.success, trigger: approved)
      .composerBarAction()
    }
    .composerBar()
  }
}

struct FailureBar: View {
  let failure: Ticket.Failure

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      Label("Visor's last response failed", systemImage: "exclamationmark.triangle")
        .font(ChatFont.subheadline.weight(.semibold))
        .foregroundStyle(Palette.red)
      Text(failure.message).font(ChatFont.caption).lineLimit(4).textSelection(.enabled)
      Text(failure.advice).font(ChatFont.caption).foregroundStyle(Palette.muted)

      if failure.needsSignIn { ModelSignInButton().padding(.top, 6) }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .composerBar()
  }
}
