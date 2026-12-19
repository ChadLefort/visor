import SwiftUI
import VisorKit

struct StageBanner: View {
  let ticket: Ticket
  let approve: () -> Void
  @State private var approved = 0

  var body: some View {
    if let status = Self.status(ticket) {
      Label(status.text, systemImage: status.symbol)
        .font(.system(size: 14))
        .foregroundStyle(Palette.muted)
        .frame(maxWidth: .infinity, minHeight: 28, alignment: .leading)
        .accessibilityAddTraits(.updatesFrequently)
    } else if let title {
      let shape = RoundedRectangle(cornerRadius: ComposerLook.radius, style: .continuous)

      HStack(alignment: blocked ? .top : .center, spacing: Space.md) {
        Image(systemName: blocked ? "exclamationmark.triangle" : "pause.circle")
          .font(.system(size: 19))
          .foregroundStyle(tint)

        VStack(alignment: .leading, spacing: Space.xxs) {
          Text(title).font(.system(size: 15, weight: .semibold)).foregroundStyle(blocked ? tint : Palette.text)

          ForEach(lines, id: \.text) { line in
            Text(line.text)
              .font(.system(size: 13))
              .foregroundStyle(line.strong ? Palette.text : Palette.muted)
              .lineSpacing(2)
              .fixedSize(horizontal: false, vertical: true)
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)

        if ticket.status == .approval || (ticket.awaitsReview && !blocked) {
          RequestChangesButton().buttonStyle(BoardButtonStyle(height: 34))
        }

        if ticket.status == .approval {
          Button("Start \(ticket.stageName)", systemImage: "play.fill") {
            approved += 1
            approve()
          }
          .sensoryFeedback(.success, trigger: approved)
          .buttonStyle(BoardButtonStyle(prominent: true, height: 34))
          .help("Start \(ticket.stageName)")
        }
      }
      .padding(.vertical, Space.md)
      .padding(.horizontal, Space.lg)
      .background(tint.opacity(blocked ? 0.06 : 0.08), in: shape)
      .controlGlass(in: shape)
      .overlay { shape.strokeBorder(tint.opacity(blocked ? 0.35 : 0.18)) }
      .accessibilityElement(children: .contain)
    }
  }

  private static func status(_ ticket: Ticket) -> (text: String, symbol: String)? {
    switch ticket.status {
    case .waiting: ("Visor is waiting for your reply", "questionmark.bubble")
    case .running: ("Working on \(ticket.stageName)", "circle.dotted")
    case .stopped: ("Stopped in \(ticket.stageName)", "pause.circle")
    default: nil
    }
  }

  private var blocked: Bool { ticket.status == .blocked }

  private var tint: Color { blocked ? Palette.red : Palette.yellow }

  private var title: String? {
    switch ticket.status {
    case .approval: "\(ticket.stageName) is ready to start"
    case .blocked: "\(ticket.stageName) is blocked"
    default: nil
    }
  }

  private var lines: [(text: String, strong: Bool)] {
    if blocked {
      return (ticket.blocker.map { [($0, true)] } ?? []) + [("Reply below and Visor continues this stage.", false)]
    }

    return [("\(ticket.statusLine). Approve to start \(ticket.stageName), or request changes.", false)]
  }
}
