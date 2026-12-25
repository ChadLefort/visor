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
    guard ticket.kind.hasStages, ticket.status != .completed else { return false }

    return ticket.failure == nil || (ticket.status != .running && ticket.status != .waiting)
  }

  private var activity: some View {
    HStack(spacing: Space.xs) {
      Label(label, systemImage: symbol)
        .foregroundStyle(tint)
        .frame(maxWidth: .infinity, minHeight: ControlHeight.regular, alignment: .leading)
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
    .font(.system(size: 16))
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
    .font(.system(size: 16))
    .composerBar(alert: true)
    .accessibilityElement(children: .contain)
  }

  private var label: String {
    switch ticket.status {
    case .approval: "\(ticket.stageName) is ready to start"
    case .waiting: "Visor is waiting for your reply"
    case .stopped: "Stopped in \(ticket.stageName)"
    default: "Working on \(ticket.stageName)"
    }
  }

  private var symbol: String {
    switch ticket.status {
    case .approval, .stopped: "pause.circle"
    case .waiting: "questionmark.bubble"
    default: "smallcircle.filled.circle"
    }
  }

  private var tint: Color {
    switch ticket.status {
    case .approval, .waiting: Palette.yellow
    default: Palette.accent
    }
  }
}
