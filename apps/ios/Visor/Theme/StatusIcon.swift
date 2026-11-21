import SwiftUI
import VisorKit

/// What a conversation is waiting on, as one small icon, like the web app's row marks.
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

  private var symbol: String {
    switch status {
    case .approval: "checkmark.shield"
    case .blocked: "exclamationmark.circle"
    case .completed: "checkmark"
    case .stopped: "stop.circle"
    default:
      if question {
        "questionmark.bubble"
      } else if unseen {
        "checkmark"
      } else {
        chat ? "bubble.left" : "circle"
      }
    }
  }

  private var color: Color {
    switch status {
    case .approval: Palette.yellow
    case .blocked, .stopped: Palette.red
    case .completed: Palette.green
    default:
      if question {
        Palette.yellow
      } else if unseen {
        Palette.green
      } else {
        Palette.dim
      }
    }
  }
}
