import SwiftUI
import VisorKit

struct LinkedItemRow: View {
  let item: LinkedItem

  var body: some View {
    HStack(spacing: 10) {
      StatusIcon(
        status: item.status, question: item.question != nil, unseen: item.unseenCompletion == true, chat: item.isChat)

      Text(item.summary).foregroundStyle(Palette.text).lineLimit(1)

      Spacer(minLength: 0)

      if let key = item.shownKey { Text(key).font(.mono(13)).foregroundStyle(Palette.dim).fixedSize() }
    }
  }
}

struct InstanceBadge: View {
  let name: String
  let icon: String?
  let color: String?
  let size: CGFloat

  init(name: String, icon: String?, color: String?, size: CGFloat = 28) {
    self.name = name
    self.icon = icon
    self.color = color
    self.size = size
  }

  init(instance: LinkMember, size: CGFloat = 28) {
    self.init(name: instance.name, icon: instance.icon, color: instance.color, size: size)
  }

  var body: some View {
    ZStack {
      RoundedRectangle(cornerRadius: size * 0.28).fill(fill)

      if let icon {
        Image("Instance-\(icon)").resizable().renderingMode(.template).scaledToFit()
          .frame(width: size * 0.56, height: size * 0.56)
      } else {
        Text(name.prefix(1).uppercased()).font(.mono(size * 0.5, weight: .bold))
      }
    }
    .foregroundStyle(ink)
    .frame(width: size, height: size)
    .accessibilityHidden(true)
  }

  private var hex: String { color ?? "" }

  private var fill: Color { Color(hexString: hex) ?? Palette.accent }

  private var ink: Color { Color(hexString: BadgeInk.on(hex)) ?? .white }
}
