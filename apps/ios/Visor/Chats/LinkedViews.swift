import SwiftUI
import VisorKit

/// A linked instance in a list: its name, and whether it answered with what it has on now.
struct LinkedInstanceRow: View {
  let instance: LinkMember
  let now: LinkedNow?

  var body: some View {
    HStack(spacing: 12) {
      InstanceBadge(instance: instance)

      VStack(alignment: .leading, spacing: 1) {
        Text(instance.name).foregroundStyle(Palette.text)
        Text(status).font(.caption).foregroundStyle(now?.error == nil ? Palette.dim : Palette.red).lineLimit(1)
      }

      Spacer(minLength: 0)

      if let count = waiting, count > 0 {
        Text("\(count)").font(.subheadline.monospacedDigit()).foregroundStyle(Palette.yellow)
      }
    }
  }

  private var waiting: Int? {
    now?.items.filter { $0.status == .approval || $0.status == .blocked || $0.question != nil }.count
  }

  private var status: String {
    guard let now else { return "Checking" }

    if let error = now.error { return error }

    let working = now.items.filter { $0.status == .running }.count

    return working == 0 ? "Online" : "Online · \(working) working"
  }
}

/// One linked item as the web's sidebar shows it: its status, key and summary.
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

  // The instance colours the web offers first, which a name without its own picks from.
  private static let colors = ["#4ec9b0", "#569cd6", "#c586c0", "#ce9178", "#dcdcaa", "#ff8e87"]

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

  private var hex: String {
    if let color = instance.color { return color }

    let sum = instance.name.lowercased().unicodeScalars.reduce(0) { $0 + Int($1.value) }

    return Self.colors[sum % (Self.colors.count - 1)]
  }

  private var color: Color { Color(hexString: hex) ?? Palette.accent }

  // Dark ink on a light colour and white on a dark one, as the web's badgeInk picks.
  private var ink: Color {
    let value = UInt32(hex.dropFirst(), radix: 16) ?? 0
    let channels = [(value >> 16) & 0xFF, (value >> 8) & 0xFF, value & 0xFF].map { channel -> Double in
      let c = Double(channel) / 255

      return c <= 0.03928 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4)
    }
    let luminance = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]

    return luminance > 0.18 ? Color(hexString: "#282c34") ?? .black : .white
  }
}
