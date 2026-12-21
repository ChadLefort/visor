import SwiftUI
import VisorKit

struct PaneChip: View {
  let item: PaneDragItem
  @Environment(\.accessibilityReduceMotion) private var still

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 12, style: .continuous)

    HStack(spacing: 8) {
      PaneIcon(image: item.icon, size: 14).foregroundStyle(Palette.accent).frame(width: 16, height: 16)

      Text(item.title).font(.system(size: 13, weight: .semibold)).foregroundStyle(Palette.text)
    }
    .lineLimit(1)
    .padding(.vertical, 8)
    .padding(.leading, 10)
    .padding(.trailing, 12)
    .background(Palette.panel.opacity(0.95), in: shape)
    .overlay { shape.strokeBorder(Palette.text.opacity(0.14)) }
    .rotationEffect(.degrees(still ? 0 : -2))
    .scaleEffect(still ? 1 : 1.03)
    .fixedSize()
    .accessibilityHidden(true)
  }
}

struct PaneChipLayer: View {
  private static let hold = CGSize(width: 24, height: -4)
  private static let room = CGSize(width: 240, height: 44)

  var body: some View {
    let drag = PaneDrag.shared

    GeometryReader { proxy in
      let origin = proxy.frame(in: .global).origin

      if let item = drag.item, let pointer = drag.pointer {
        let at = CGPoint(
          x: min(max(pointer.x - origin.x + Self.hold.width, Self.room.width), proxy.size.width),
          y: min(max(pointer.y - origin.y + Self.hold.height, Self.room.height), proxy.size.height - Self.room.height))

        PaneChip(item: item)
          .frame(width: 0, height: 0, alignment: .trailing)
          .offset(x: at.x, y: at.y)
          .transition(.opacity.combined(with: .scale(scale: 0.92)))
      }
    }
    .allowsHitTesting(false)
    .animation(DeskMotion.enter, value: drag.pointer != nil)
  }
}
