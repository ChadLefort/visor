import SwiftUI

enum TabTrack {
  static let inset: CGFloat = 2
  static let tab = ControlHeight.regular - inset * 2
}

struct TabAddButton: View {
  let tip: String
  let keys: String?
  let add: () -> Void
  @Environment(\.isEnabled) private var enabled
  @State private var hovered = false

  var body: some View {
    Button(action: add) {
      Image(systemName: "plus")
        .font(.system(size: 12, weight: .medium))
        .foregroundStyle(hovered && enabled ? Palette.text : Palette.dim)
        .frame(width: 28, height: TabTrack.tab)
        .tabFill(shown: false, hovered: hovered && enabled)
        .contentShape(Capsule())
    }
    .buttonStyle(.plain)
    .onHover { hovered = $0 }
    .animation(DeskMotion.hover, value: hovered)
    .opacity(enabled ? 1 : 0.4)
    .accessibilityLabel("New tab")
    .hint(tip, keys: keys)
  }
}

struct TabCloseButton: View {
  let name: String
  let shown: Bool
  let close: () -> Void
  @State private var hovered = false

  var body: some View {
    Button("Close tab", systemImage: "xmark", action: close)
      .labelStyle(.iconOnly)
      .font(.system(size: 9, weight: .bold))
      .foregroundStyle(hovered ? Palette.text : Palette.dim)
      .frame(width: 18, height: 18)
      .background(Palette.text.opacity(hovered ? 0.1 : 0), in: .circle)
      .contentShape(.circle)
      .buttonStyle(.plain)
      .onHover { hovered = $0 }
      .opacity(shown ? 1 : 0)
      .allowsHitTesting(shown)
      .hint("Close tab")
      .accessibilityLabel("Close \(name)")
  }
}

extension View {
  func tabFill(shown: Bool, hovered: Bool) -> some View {
    background(Palette.text.opacity(shown ? 0.14 : hovered ? 0.06 : 0), in: Capsule())
  }

  func tabTrack() -> some View { padding(TabTrack.inset).controlGlass(in: Capsule()) }
}
