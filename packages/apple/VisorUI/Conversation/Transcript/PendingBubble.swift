import SwiftUI
import VisorKit

private enum WaitingLook {
  #if os(macOS)
    static let fills = true
    static let radius = ProseLook.toolRadius
  #else
    static let fills = false
    static let radius: CGFloat = 18
  #endif
}

struct PendingText: View {
  @Environment(AppModel.self) private var app
  let content: MessagePick.Split

  var body: some View {
    let fills = WaitingLook.fills && app.dashboard?.messageSides != true

    VStack(alignment: .leading, spacing: 10) { OwnerMessageContent(content: content) }
      .foregroundStyle(Palette.muted)
      .padding(.horizontal, 14).padding(.vertical, 10)
      .frame(maxWidth: fills ? .infinity : nil, alignment: .leading)
      .background(Palette.panel.opacity(0.6), in: .rect(cornerRadius: WaitingLook.radius))
  }
}

struct WaitingMessage<Message: View, Actions: View>: View {
  @Environment(AppModel.self) private var app
  @Environment(\.ownerMessageWidth) private var widest
  @ViewBuilder let message: Message
  @ViewBuilder let actions: Actions

  var body: some View {
    let sides = app.dashboard?.messageSides ?? false
    let photo = app.ownerPhoto == nil ? 0 : OwnerPhoto.size + OwnerPhoto.gap

    VStack(alignment: sides ? .trailing : .leading, spacing: 6) {
      message.frame(maxWidth: sides ? widest : nil, alignment: sides ? .trailing : .leading)
      HStack(spacing: 14) { actions }
        .font(ChatFont.caption)
        .buttonStyle(.plain)
    }
    .padding(.leading, sides ? OwnerPhoto.room : AssistantMark.size + AssistantMark.gap)
    .padding(.trailing, sides ? photo : WaitingLook.fills ? 0 : OwnerPhoto.room)
    .frame(maxWidth: .infinity, alignment: sides ? .trailing : .leading)
  }
}

struct PendingBubble: View {
  let pending: PendingMessage
  let sendNow: () -> Void
  let withdraw: () -> Void

  var body: some View {
    WaitingMessage {
      PendingText(content: pending.content)
        .rowActions {
          Button("Send now", systemImage: "paperplane", action: sendNow)
          Button("Withdraw", systemImage: "arrow.uturn.backward", action: withdraw)
        }
    } actions: {
      Text(pending.steers ? "Queued to steer" : "Queued for after this turn").foregroundStyle(Palette.dim)
      Button("Send now", action: sendNow).foregroundStyle(Palette.accent)
      Button("Withdraw", action: withdraw).foregroundStyle(Palette.muted)
    }
  }
}
