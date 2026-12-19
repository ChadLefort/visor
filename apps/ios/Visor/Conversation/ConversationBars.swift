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
      .fontWeight(.semibold)
      .buttonStyle(.glassProminent)
      .foregroundStyle(Palette.onAccent)
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 10)
    .glassEffect(Palette.glass, in: .rect(cornerRadius: 22))
    .padding(.horizontal, 12)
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
      Text("Send a message to try again.").font(ChatFont.caption).foregroundStyle(Palette.muted)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding(.horizontal, 16)
    .padding(.vertical, 10)
    .glassEffect(Palette.glass, in: .rect(cornerRadius: 22))
    .padding(.horizontal, 12)
  }
}

struct UnreachableInstance: View {
  @Environment(AppModel.self) private var app
  let model: ConversationModel

  var body: some View {
    if let problem = model.unreachable, let instance = model.instance {
      ContentUnavailableView {
        Label("Can't open \(instance.name)", systemImage: "network.slash")
      } description: {
        Text(problem)
      } actions: {
        Button("Try again") {
          app.forgetLinked(instance)
          Task { await model.start(app) }
        }
        .buttonStyle(.glassProminent)
      }
      .screenBackground()
    }
  }
}
