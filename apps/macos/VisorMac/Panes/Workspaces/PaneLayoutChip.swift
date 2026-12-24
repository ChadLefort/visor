import SwiftUI
import VisorKit

struct PaneLayoutChip: View {
  @Environment(PaneStore.self) private var store
  @Environment(Keyboard.self) private var keyboard
  @State private var hovered = false

  var body: some View {
    let key = keyboard.preferences.keys.labels("panes.map").first
    let tip = ["Panes", key].compactMap(\.self).joined(separator: " ")

    Button {
      PaneMap.shared.toggle()
    } label: {
      HStack(spacing: 8) {
        PaneMiniMap(workspace: store.bar.shown).frame(width: 44, height: 28)

        Text(store.count).font(.system(size: 12, weight: .medium)).foregroundStyle(
          hovered ? Palette.text : Palette.muted)
      }
      .padding(.vertical, 4)
      .padding(.leading, 6)
      .padding(.trailing, 10)
      .controlGlass(in: Capsule())
      .contentShape(Capsule())
    }
    .buttonStyle(.plain)
    .onHover { hovered = $0 }
    .animation(DeskMotion.hover, value: hovered)
    .fixedSize()
    .padding(.horizontal, ToolbarButtonStyle.itemGap)
    .underPaneMap()
    .help(tip)
    .accessibilityLabel("\(tip), \(store.countLine)")
  }
}

extension View {
  // oxlint-disable-next-line visor/comments -- AppKit draws toolbar items above the window's content
  /// The toolbar's items are drawn above the window's content, the modal's scrim included, so they dim themselves.
  func underPaneMap() -> some View { underWindowModal() }
}

struct PaneMiniMap: View {
  let workspace: PaneWorkspace

  var body: some View {
    Canvas { context, size in
      let frames = PaneFrames.solve(workspace.root, in: CGRect(origin: .zero, size: size), gap: 0, least: .zero).panes

      for (pane, frame) in frames {
        let focused = pane == workspace.focused
        let shape = Path(roundedRect: frame.insetBy(dx: 1, dy: 1), cornerRadius: 3, style: .continuous)

        context.fill(shape, with: .color(focused ? Palette.accent.opacity(0.45) : Palette.border))
        context.stroke(
          Path(roundedRect: frame.insetBy(dx: 1.5, dy: 1.5), cornerRadius: 2.5, style: .continuous),
          with: .color(focused ? Palette.accent : Palette.borderStrong), lineWidth: 1)
      }
    }
    .accessibilityHidden(true)
  }
}
