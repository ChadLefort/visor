import SwiftUI
import VisorKit

struct UserBubble: View {
  @Environment(AppModel.self) private var app
  @Environment(\.ownerMessageWidth) private var widest
  let message: Message

  var body: some View {
    let sides = app.dashboard?.messageSides ?? false

    HStack(alignment: .top, spacing: sides ? 10 : AssistantMark.gap) {
      if sides {
        Spacer(minLength: 40)
        bubble.frame(maxWidth: widest, alignment: .trailing)

        if app.ownerPhoto != nil { AccountAvatar(owner: app.owner, size: 26).padding(.top, 2) }
      } else {
        AccountAvatar(owner: app.owner, size: AssistantMark.size)
        bubble.frame(maxWidth: widest, alignment: .leading)
        Spacer(minLength: 40)
      }
    }
  }

  private var bubble: some View {
    let split = MessagePick.split(text: message.text, images: message.images ?? [])

    return VStack(alignment: .leading, spacing: 10) {
      if let note = VoiceNote(split.text) {
        VoiceNoteView(note: note)
      } else if !split.text.isEmpty {
        MessageWithFiles(text: split.text)
      }

      if !split.images.isEmpty { Pictures(pictures: split.images.map(Picture.attached)) }

      if !split.picks.isEmpty { PickCards(picks: split.picks) }
    }
    .padding(.horizontal, 14)
    .padding(.vertical, 10)
    .background(Palette.panelLight, in: .rect(cornerRadius: 18))
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("owner-message")
  }
}
