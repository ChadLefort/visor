import SwiftUI
import VisorKit

struct UserBubble: View {
  let message: Message

  var body: some View {
    OwnerRow {
      OwnerMessageContent(content: MessagePick.split(text: message.text, images: message.images ?? []))
    }
  }
}

struct OwnerRow<Content: View>: View {
  @Environment(AppModel.self) private var app
  @Environment(\.ownerMessageWidth) private var widest
  var ghost = false
  @ViewBuilder let content: Content

  var body: some View {
    let sides = app.dashboard?.messageSides ?? false

    HStack(alignment: .top, spacing: sides ? OwnerPhoto.gap : AssistantMark.gap) {
      if sides {
        Spacer(minLength: OwnerPhoto.room)
        bubble.frame(maxWidth: widest, alignment: .trailing)

        if app.ownerPhoto != nil { picture(OwnerPhoto.size).padding(.top, 2) }
      } else {
        picture(AssistantMark.size)
        bubble.frame(maxWidth: widest, alignment: .leading)
        Spacer(minLength: OwnerPhoto.room)
      }
    }
  }

  @ViewBuilder private func picture(_ size: CGFloat) -> some View {
    if ghost { AvatarBone(size: size) } else { AccountAvatar(owner: app.owner, size: size) }
  }

  private var bubble: some View {
    let shape = RoundedRectangle(cornerRadius: 18)

    return VStack(alignment: .leading, spacing: 10) { content }
      .padding(.horizontal, 14)
      .padding(.vertical, 10)
      .background(Palette.ownerMessage, in: shape)
      .overlay { shape.strokeBorder(Palette.ownerMessageBorder) }
      .accessibilityElement(children: .contain)
      .accessibilityIdentifier("owner-message")
  }
}
