import SwiftUI

struct GroupHeader<Icon: View>: View {
  let title: String
  var detail: String?
  let count: Int
  var counting = "chats"
  var tint: Color?
  let closed: Bool
  let fold: () -> Void
  var newChat: (label: String, start: () -> Void)?
  var edit: (() -> Void)?
  @ViewBuilder let icon: () -> Icon

  var body: some View {
    HStack(spacing: 8) {
      HStack(spacing: 8) {
        Image(systemName: "chevron.down")
          .font(.caption.weight(.bold))
          .rotationEffect(.degrees(closed ? -90 : 0))
        icon()
        Text(title).lineLimit(1)
        if let detail { Text(detail).font(.caption).foregroundStyle(Palette.dim).lineLimit(1) }
        Text("\(count)").font(.caption.weight(.semibold)).padding(.horizontal, 7).padding(.vertical, 2)
          .background(tint?.opacity(0.18) ?? Palette.panelLight, in: .capsule)
        Spacer(minLength: 0)
      }
      .contentShape(.rect)
      .onTapGesture(perform: fold)
      .onLongPressGesture { edit?() }
      .accessibilityElement(children: .ignore)
      .accessibilityLabel("\([title, detail].compactMap(\.self).joined(separator: ", ")), \(count) \(counting)")
      .accessibilityValue(closed ? "Folded" : "Open")
      .accessibilityAddTraits(.isButton)
      .accessibilityAction(.default, fold)
      .accessibilityActions {
        if let edit { Button("Edit project", action: edit) }
      }

      if let newChat {
        Button(newChat.label, systemImage: "plus", action: newChat.start).headerPlus()
      }
    }
    .font(.subheadline.weight(.semibold))
    .foregroundStyle(Palette.muted)
    .textCase(nil)
  }
}

extension View {
  func headerPlus() -> some View {
    labelStyle(.iconOnly)
      .font(.body.weight(.semibold))
      .foregroundStyle(Palette.accent)
      .frame(width: 32, height: 32)
      .background(Palette.panel, in: .circle)
      .buttonStyle(.plain)
  }
}
