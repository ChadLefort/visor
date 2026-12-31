import SwiftUI
import VisorKit

struct StageBanner: View {
  let ticket: Ticket
  let approve: () -> Void
  @State private var approved = 0

  var body: some View {
    if let failure = ticket.failure {
      alert(
        "Visor's last response failed", message: failure.message, detail: failure.advice, signIn: failure.needsSignIn)
    }

    if shown {
      if ticket.status == .blocked {
        alert(
          "\(ticket.stageName) is blocked", message: ticket.blocker,
          detail: "Reply below and Visor continues this stage.")
      } else {
        activity
      }
    }
  }

  private var shown: Bool {
    guard ticket.kind.hasStages else { return false }

    switch ticket.status {
    case .approval, .blocked: return true
    case .waiting: return ticket.failure == nil
    default: return false
    }
  }

  private var activity: some View {
    HStack(spacing: Space.xs) {
      Label(label, systemImage: ticket.status == .approval ? "pause.circle" : "questionmark.bubble")
        .foregroundStyle(Palette.yellow)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityAddTraits(.updatesFrequently)

      if ticket.status == .approval {
        Button("Start \(ticket.stageName)", systemImage: "play") {
          approved += 1
          approve()
        }
        .sensoryFeedback(.success, trigger: approved)
        .composerBarAction()
        .help("Start \(ticket.stageName)")
      }
    }
    .font(.desk(.body))
    .composerBar()
    .accessibilityElement(children: .contain)
  }

  private func alert(_ title: String, message: String?, detail: String, signIn: Bool = false) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: Space.sm) {
      Image(systemName: "exclamationmark.triangle").foregroundStyle(Palette.red).accessibilityHidden(true)

      VStack(alignment: .leading, spacing: 6) {
        Text(title).fontWeight(.medium).foregroundStyle(Palette.red)

        if let message { Text(message).foregroundStyle(Palette.text).textSelection(.enabled) }

        Text(detail).foregroundStyle(Palette.muted)
      }
      .frame(maxWidth: .infinity, alignment: .leading)

      if signIn { ModelSignInButton() }
    }
    .font(.desk(.body))
    .composerBar(alert: true)
    .accessibilityElement(children: .contain)
  }

  private var label: String {
    ticket.status == .approval ? "\(ticket.stageName) is ready to start" : "Visor is waiting for your reply"
  }
}
