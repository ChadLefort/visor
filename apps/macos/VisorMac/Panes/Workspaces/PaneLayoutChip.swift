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
        PaneMiniMap(workspace: store.bar.shown).frame(width: 32, height: 16)

        if store.bar.shown.maximized != nil || !store.floating.isEmpty {
          Text(store.countLine).font(.desk(.note, weight: .medium)).foregroundStyle(
            hovered ? Palette.text : Palette.muted
          )
        }
      }
      .padding(.horizontal, Space.sm)
      .frame(height: ControlHeight.regular)
      .controlGlass(in: Capsule())
      .contentShape(Capsule())
    }
    .buttonStyle(.plain)
    .onHover { hovered = $0 }
    .animation(DeskMotion.hover, value: hovered)
    .fixedSize()
    .padding(.horizontal, ToolbarButtonStyle.itemGap)
    .underPaneMap()
    .help("\(tip), \(store.countLine)")
    .accessibilityLabel("\(tip), \(store.countLine)")
  }
}

extension View {
  // oxlint-disable-next-line visor/comments -- AppKit draws toolbar items above the window's content, a modal's scrim included, so they dim themselves
  func underPaneMap() -> some View { underWindowModal() }
}

struct PaneMiniMap: View {
  let workspace: PaneWorkspace

  var body: some View {
    Canvas { context, size in
      let frames = PaneFrames.solve(workspace.root, in: CGRect(origin: .zero, size: size), gap: 0, least: .zero).panes

      for (pane, frame) in frames {
        let focused = pane == workspace.focused
        let shape = Self.shape(of: frame, in: size)

        context.fill(shape, with: .color(focused ? Palette.accent.opacity(0.45) : Palette.border))
        context.stroke(shape, with: .color(focused ? Palette.accent : Palette.borderStrong), lineWidth: 1)
      }
    }
    .accessibilityHidden(true)
  }

  private static func shape(of frame: CGRect, in size: CGSize) -> Path {
    let left = frame.minX < 1
    let right = frame.maxX > size.width - 1
    let top = frame.minY < 1
    let bottom = frame.maxY > size.height - 1
    let radius = { (outer: Bool) in outer ? 5.0 : 2.0 }

    return UnevenRoundedRectangle(
      topLeadingRadius: radius(top && left), bottomLeadingRadius: radius(bottom && left),
      bottomTrailingRadius: radius(bottom && right), topTrailingRadius: radius(top && right), style: .continuous
    )
    .path(in: frame.insetBy(dx: 0.75, dy: 0.75))
  }
}
