import SwiftUI
import VisorKit

struct StatusIcon: View {
  let status: TicketStatus
  var question = false
  var unseen = false
  var chat = false

  init(ticket: Ticket) {
    status = ticket.status
    question = ticket.question != nil
    unseen = ticket.unseenCompletion == true
    chat = ticket.isChat
  }

  init(status: TicketStatus, question: Bool = false, unseen: Bool = false, chat: Bool = false) {
    self.status = status
    self.question = question
    self.unseen = unseen
    self.chat = chat
  }

  var body: some View {
    Group {
      if status == .running {
        ProgressView().controlSize(.small).tint(Palette.accent)
      } else {
        Image(systemName: symbol).foregroundStyle(color)
      }
    }
    .font(.system(size: 15, weight: .medium))
    .frame(width: 20, height: 20)
  }

  // A stopped conversation, an unread finish and an idle one are marks only the app's lists show.
  private var shared: ActivityStatus? {
    if status == .completed { return .done }

    let mark = ActivityStatus(status, asking: question)

    return mark.needsOwner ? mark : nil
  }

  private var symbol: String {
    if status == .stopped { return "stop.circle" }

    if let shared { return shared.symbol }

    return unseen ? "checkmark" : chat ? "bubble.left" : "circle"
  }

  private var color: Color {
    if status == .stopped { return Palette.red }

    if let shared { return SurfaceColors.theme(shared.role) }

    return unseen ? Palette.green : Palette.dim
  }
}
