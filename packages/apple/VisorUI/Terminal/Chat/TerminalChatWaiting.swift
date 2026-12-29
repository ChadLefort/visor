import SwiftUI
import VisorKit

struct TerminalChatWaiting: View {
  let snapshot: TerminalChatSnapshot
  let onSendNow: () async -> Void

  @State private var sending = false

  var body: some View {
    ForEach(snapshot.waiting) { queued in
      WaitingMessage {
        PendingText(content: queued.content)
      } actions: {
        Text(queued.state).foregroundStyle(Palette.dim)

        if queued.id == snapshot.sendsNow {
          Button("Send now", action: sendNow)
            .foregroundStyle(Palette.accent)
            .disabled(sending)
        }
      }
      .accessibilityElement(children: .contain)
    }
  }

  private func sendNow() {
    sending = true

    Task {
      await onSendNow()
      sending = false
    }
  }
}
