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
        bubble(sides: true).frame(maxWidth: widest, alignment: .trailing)

        if app.ownerPhoto != nil { AccountAvatar(owner: app.owner, size: 26).padding(.top, 2) }
      } else {
        if app.ownerPhoto == nil {
          OwnerTile(owner: app.owner)
        } else {
          AccountAvatar(owner: app.owner, size: AssistantMark.size)
        }
        bubble(sides: false).frame(maxWidth: widest, alignment: .leading)
        Spacer(minLength: 0)
      }
    }
  }

  private func bubble(sides: Bool) -> some View {
    let split = MessagePick.split(text: message.text, images: message.images ?? [])
    let shape = UnevenRoundedRectangle(
      topLeadingRadius: sides ? 7 : 0, bottomLeadingRadius: 7, bottomTrailingRadius: 7,
      topTrailingRadius: sides ? 0 : 7, style: .continuous)

    return VStack(alignment: .leading, spacing: Space.xs) {
      if let name = app.owner?.name {
        Text(name).font(.system(size: 13, weight: .semibold)).foregroundStyle(Palette.text)
      }

      if let note = VoiceNote(split.text) {
        VoiceNoteView(note: note)
      } else if !split.text.isEmpty {
        MessageWithFiles(text: split.text)
      }

      if !split.images.isEmpty { Pictures(pictures: split.images.map(Picture.attached)) }

      if !split.picks.isEmpty { PickCards(picks: split.picks) }
    }
    .padding(.top, Space.xs)
    .padding(.horizontal, 15)
    .padding(.bottom, 14)
    .frame(maxWidth: sides ? nil : .infinity, alignment: .leading)
    .background(Palette.panel.mix(with: Palette.text, by: 0.02), in: shape)
    .overlay { shape.strokeBorder(Palette.border.opacity(0.44)) }
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("owner-message")
  }
}

private struct OwnerTile: View {
  let owner: Owner?

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 8, style: .continuous)

    Text(owner.map { Initials.of($0.name) } ?? "?")
      .font(.system(size: 12, weight: .semibold))
      .foregroundStyle(Palette.purple)
      .frame(width: AssistantMark.size, height: AssistantMark.size)
      .background(Palette.panel.mix(with: Palette.purple, by: 0.18), in: shape)
      .overlay { shape.strokeBorder(Palette.border) }
      .accessibilityHidden(true)
  }
}
