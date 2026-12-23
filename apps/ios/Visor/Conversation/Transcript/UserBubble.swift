import SwiftUI
import VisorKit

struct UserBubble: View {
  let message: Message

  var body: some View {
    let split = MessagePick.split(text: message.text, images: message.images ?? [])

    OwnerRow {
      if let note = VoiceNote(split.text) {
        VoiceNoteView(note: note)
      } else if !split.text.isEmpty {
        MessageWithFiles(text: split.text)
      }

      if !split.images.isEmpty { Pictures(pictures: split.images.map(Picture.attached)) }

      if !split.picks.isEmpty { PickCards(picks: split.picks) }
    }
  }
}

/// The owner's side of a chat: their picture and a bubble. A ghost has a bone where the picture goes.
struct OwnerRow<Content: View>: View {
  @Environment(AppModel.self) private var app
  @Environment(\.ownerMessageWidth) private var widest
  var ghost = false
  @ViewBuilder let content: Content

  var body: some View {
    let sides = app.dashboard?.messageSides ?? false

    HStack(alignment: .top, spacing: sides ? 10 : AssistantMark.gap) {
      if sides {
        Spacer(minLength: 40)
        bubble.frame(maxWidth: widest, alignment: .trailing)

        if app.ownerPhoto != nil { picture(26).padding(.top, 2) }
      } else {
        picture(AssistantMark.size)
        bubble.frame(maxWidth: widest, alignment: .leading)
        Spacer(minLength: 40)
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
