import SwiftUI
import VisorKit

struct LinkedItemRow: View {
  let item: LinkedItem

  var body: some View {
    HStack(spacing: 10) {
      StatusIcon(
        status: item.status, question: item.question != nil, unseen: item.unseenCompletion == true, chat: item.isChat)

      if !item.isChat { Text(item.key).font(.mono(14)).foregroundStyle(Palette.dim) }

      Text(item.summary).foregroundStyle(Palette.text).lineLimit(1)

      Spacer(minLength: 0)
    }
  }
}

/// A linked instance's badge, as the web's InstanceBadge draws it: its icon, or its name's first
/// letter, on its colour, or a colour its name picks from the theme's.
struct InstanceBadge: View {
  let instance: LinkMember
  var size: CGFloat = 28

  var body: some View {
    ZStack {
      RoundedRectangle(cornerRadius: size * 0.28).fill(color)

      if let icon = instance.icon {
        Image("Instance-\(icon)").resizable().renderingMode(.template).scaledToFit()
          .frame(width: size * 0.56, height: size * 0.56)
      } else {
        Text(instance.name.prefix(1).uppercased()).font(.mono(size * 0.5, weight: .bold))
      }
    }
    .foregroundStyle(ink)
    .frame(width: size, height: size)
    .accessibilityHidden(true)
  }

  private var hex: String { instance.color ?? InstanceColors.color(for: instance.name) }

  private var color: Color { Color(hexString: hex) ?? Palette.accent }

  private var ink: Color { Color(hexString: BadgeInk.on(hex)) ?? .white }
}
