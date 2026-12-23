import SwiftUI
import VisorKit

struct PendingText: View {
  let content: MessagePick.Split

  var body: some View {
    VStack(alignment: .leading, spacing: 10) { OwnerMessageContent(content: content) }
      .foregroundStyle(Palette.muted)
      .padding(.horizontal, 14).padding(.vertical, 10)
      .background(Palette.panel.opacity(0.6), in: .rect(cornerRadius: 18))
  }
}

struct PendingBubble: View {
  @Environment(\.ownerMessageWidth) private var widest
  let pending: PendingMessage
  let sendNow: () -> Void
  let withdraw: () -> Void

  var body: some View {
    VStack(alignment: .trailing, spacing: 6) {
      PendingText(content: pending.content)
        .frame(maxWidth: widest, alignment: .trailing)
        .rowActions {
          Button("Send now", systemImage: "paperplane", action: sendNow)
          Button("Withdraw", systemImage: "arrow.uturn.backward", action: withdraw)
        }

      HStack(spacing: 14) {
        Text(pending.steers ? "Queued to steer" : "Queued for after this turn").foregroundStyle(Palette.dim)
        Button("Send now", action: sendNow).foregroundStyle(Palette.accent)
        Button("Withdraw", action: withdraw).foregroundStyle(Palette.muted)
      }
      .font(ChatFont.caption)
      .buttonStyle(.plain)
    }
    .frame(maxWidth: .infinity, alignment: .trailing)
  }
}
