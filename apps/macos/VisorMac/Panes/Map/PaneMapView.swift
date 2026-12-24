import AppKit
import SwiftUI
import VisorKit

struct PaneMapLayer: View {
  @Environment(AppModel.self) private var app
  @Environment(Keyboard.self) private var keyboard
  @Environment(PaneStore.self) private var store

  var body: some View {
    let map = PaneMap.shared

    ZStack {
      if map.open { PaneMapView(map: map).transition(.opacity) }
    }
    .allowsHitTesting(map.open)
    .animation(DeskMotion.fade, value: map.open)
    .onChange(of: app.paletteOpen || keyboard.guideOpen || store.closing != nil) { _, covered in
      if covered { map.close() }
    }
  }
}

struct PaneMapScrim: View {
  let map: PaneMap
  @Environment(\.accessibilityReduceTransparency) private var plain

  var body: some View {
    let veil = ThemeStore.shared.theme.light ? Palette.bg : PaneLook.shade

    ZStack {
      if !plain { PaneMapBlur() }

      plain ? Palette.bg.opacity(0.92) : veil.opacity(0.45)
    }
    .ignoresSafeArea()
    .contentShape(.rect)
    .allowsHitTesting(map.open)
    .onTapGesture { map.close() }
    .accessibilityLabel("Close the pane map")
    .accessibilityAddTraits(.isButton)
  }
}

private struct PaneMapBlur: NSViewRepresentable {
  func makeNSView(context: Context) -> NSVisualEffectView {
    let view = NSVisualEffectView()

    view.blendingMode = .withinWindow
    view.material = .hudWindow
    view.state = .active

    return view
  }

  func updateNSView(_ view: NSVisualEffectView, context: Context) {}
}

private struct PaneMapView: View {
  private static let gap = 12.5
  private static let inset = 4.0
  private static let floatingTile = CGSize(width: 160, height: 96)

  let map: PaneMap
  @Environment(AppModel.self) private var app
  @Environment(PaneStore.self) private var store
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var settled = false
  @State private var pointer = PointerBox()

  var body: some View {
    let workspace = store.shown

    GeometryReader { proxy in
      let origin = proxy.frame(in: .global).origin
      let hasFloating = !store.floating.isEmpty
      let size = Self.size(in: proxy.size, room: store.bounds.size, hasFloating: hasFloating)
      let footerHeight = hasFloating ? Self.floatingTile.height + 76 : 54
      let boxOrigin = CGPoint(
        x: (proxy.size.width - size.width) / 2,
        y: max(24, (proxy.size.height - (size.height + 22 + footerHeight)) / 2))
      let tiles = PaneFrames.solve(
        workspace.root, in: CGRect(origin: .zero, size: size).insetBy(dx: Self.inset, dy: Self.inset), gap: Self.gap,
        least: .zero
      )
      .panes
      let panes = workspace.frames(in: store.bounds).panes

      ZStack {
        PaneMapScrim(map: map)

        VStack(spacing: 22) {
          ZStack(alignment: .topLeading) {
            ForEach(Array(workspace.panes.enumerated()), id: \.element) { at, pane in
              if let model = store.models[pane], let tile = tiles[pane] {
                let from = panes[pane]?.offsetBy(
                  dx: store.area.minX - origin.x - boxOrigin.x, dy: store.area.minY - origin.y - boxOrigin.y)

                PaneMapTileSlot(
                  map: map, pane: pane, number: at + 1, face: app.face(of: model), focused: pane == workspace.focused,
                  tile: tile, from: from, settled: settled, pointer: pointer)
              }
            }
          }
          .frame(width: size.width, height: size.height, alignment: .topLeading)

          if hasFloating { floating(store, after: workspace.panes.count) }

          PaneKeyLegend().frame(maxWidth: 980)
        }
        .padding(.horizontal, 24)
      }
      .frame(width: proxy.size.width, height: proxy.size.height)
    }
    .ignoresSafeArea()
    .background { PaneMapKeys(map: map) }
    .onAppear {
      guard !settled else { return }

      withAnimation(DeskMotion.panel(still: still)) { settled = true }
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Pane map")
    .accessibilityAddTraits(.isModal)
  }

  private func floating(_ store: PaneStore, after docked: Int) -> some View {
    PaneLegendFlow(across: Self.gap, down: Self.gap) {
      ForEach(Array(store.floating.enumerated()), id: \.element.pane) { at, floated in
        if let model = store.models[floated.pane] {
          PaneMapFloatingSlot(
            map: map, pane: floated.pane, number: docked + at + 1, face: app.face(of: model),
            focused: store.keyed == floated.pane, size: Self.floatingTile, settled: settled, pointer: pointer)
        }
      }
    }
    .frame(maxWidth: 980)
    .opacity(settled ? 1 : 0)
  }

  private static func size(in window: CGSize, room: CGSize, hasFloating: Bool) -> CGSize {
    let aspect = room.width > 0 && room.height > 0 ? room.height / room.width : 0.6
    let width = min(max(window.width * 0.53, 560), 1200, window.width - 48)
    let limit = max(window.height * 0.62 - (hasFloating ? 80 : 0), 220)
    let height = min(width * aspect, limit)

    return CGSize(width: height / aspect, height: height)
  }
}

private final class PointerBox {
  var last: CGPoint?

  // oxlint-disable-next-line visor/comments -- SwiftUI reports a hover when a view moves under a still pointer
  /// A tile that moves under a pointer that is standing still reports a hover too, as when a pane closes from
  /// the map, so only a pointer that has itself moved picks a tile.
  func hovered(_ phase: HoverPhase, over pane: PaneID, settled: Bool, map: PaneMap) {
    guard case .active(let at) = phase else { return }

    if settled, let previous = last, hypot(previous.x - at.x, previous.y - at.y) > 1, map.selection != pane {
      map.select(pane)
    }

    last = at
  }
}

private struct PaneMapTileSlot: View {
  let map: PaneMap
  let pane: PaneID
  let number: Int
  let face: PaneFace
  let focused: Bool
  let tile: CGRect
  let from: CGRect?
  let settled: Bool
  let pointer: PointerBox

  var body: some View {
    let selected = pane == map.selection
    let lifted = settled && selected && (!focused || map.navigated)
    let scale =
      settled
      ? (lifted ? 1.02 : 1)
      : from.map { min($0.width / max(tile.width, 1), $0.height / max(tile.height, 1)) } ?? 1
    let offset =
      settled
      ? tile.origin
      : from.map { CGPoint(x: $0.midX - tile.width / 2, y: $0.midY - tile.height / 2) } ?? tile.origin

    PaneMapTile(number: number, face: face, focused: focused, selected: selected) {
      map.go(to: pane)
    }
    .frame(width: tile.width, height: tile.height)
    .scaleEffect(scale)
    .offset(x: offset.x, y: offset.y)
    .animation(DeskMotion.hover, value: selected)
    .onContinuousHover(coordinateSpace: .global) { pointer.hovered($0, over: pane, settled: settled, map: map) }
    .zIndex(lifted ? 1 : 0)
  }
}

private struct PaneMapFloatingSlot: View {
  let map: PaneMap
  let pane: PaneID
  let number: Int
  let face: PaneFace
  let focused: Bool
  let size: CGSize
  let settled: Bool
  let pointer: PointerBox

  var body: some View {
    let selected = pane == map.selection
    let lifted = settled && selected && (!focused || map.navigated)

    PaneMapTile(number: number, face: face, focused: focused, selected: selected, floating: true) {
      map.go(to: pane)
    }
    .frame(width: size.width, height: size.height)
    .scaleEffect(lifted ? 1.02 : 1)
    .animation(DeskMotion.hover, value: selected)
    .onContinuousHover(coordinateSpace: .global) { pointer.hovered($0, over: pane, settled: settled, map: map) }
    .zIndex(lifted ? 1 : 0)
  }
}
