import SwiftUI
import VisorKit

struct TerminalChatWaiting: View {
  let snapshot: TerminalChatSnapshot
  let onSendNow: () async -> Void

  @Environment(\.ownerMessageWidth) private var widest
  @State private var sending = false

  var body: some View {
    ForEach(snapshot.waiting) { queued in
      VStack(alignment: .trailing, spacing: 6) {
        PendingText(content: queued.content)
          .frame(maxWidth: widest, alignment: .trailing)

        HStack(spacing: 14) {
          Text(queued.state).foregroundStyle(Palette.dim)

          if queued.id == snapshot.sendsNow {
            Button("Send now", action: sendNow)
              .foregroundStyle(Palette.accent)
              .disabled(sending)
          }
        }
        .font(ChatFont.caption)
        .buttonStyle(.plain)
      }
      .frame(maxWidth: .infinity, alignment: .trailing)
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
