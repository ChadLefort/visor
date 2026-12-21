import SwiftUI
import VisorKit

struct PaneMapLayer: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    let map = PaneMap.shared

    ZStack {
      if map.open { PaneMapView(map: map).transition(.opacity) }
    }
    .animation(DeskMotion.fade, value: map.open)
    .onChange(of: app.paletteOpen || Keyboard.shared.guideOpen) { _, covered in
      if covered { map.close() }
    }
  }
}

struct PaneMapScrim: View {
  let map: PaneMap
  @Environment(\.accessibilityReduceTransparency) private var plain

  var body: some View {
    (plain ? Palette.bg.opacity(0.92) : PaneLook.shade.opacity(0.55))
      .ignoresSafeArea()
      .contentShape(.rect)
      .onTapGesture { map.close() }
      .accessibilityLabel("Close the pane map")
      .accessibilityAddTraits(.isButton)
  }
}

private struct PaneMapView: View {
  private static let space = "pane-map"
  private static let gap = 12.5
  private static let inset = 4.0
  private static let floatingTile = CGSize(width: 160, height: 96)

  let map: PaneMap
  @Environment(AppModel.self) private var app
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var box: CGRect?
  @State private var settled = false
  @State private var pointer: CGPoint?

  var body: some View {
    let store = PaneStore.shared
    let workspace = store.shown
    let space = Self.space

    GeometryReader { proxy in
      let origin = proxy.frame(in: .global).origin
      let size = Self.size(in: proxy.size, room: store.bounds.size)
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
                let from = box.flatMap { box in
                  panes[pane]?.offsetBy(
                    dx: store.area.minX - origin.x - box.minX, dy: store.area.minY - origin.y - box.minY)
                }
                let frame = settled ? tile : from ?? tile

                PaneMapTile(
                  number: at + 1, face: app.face(of: model), focused: pane == workspace.focused,
                  selected: pane == map.selection
                ) {
                  map.go(to: pane)
                }
                .scaleEffect(settled && pane == map.selection ? 1.02 : 1)
                .frame(width: frame.width, height: frame.height)
                .offset(x: frame.minX, y: frame.minY)
                .onContinuousHover(coordinateSpace: .global) { hovered($0, over: pane) }
                .zIndex(pane == map.selection ? 1 : 0)
              }
            }
          }
          .frame(width: size.width, height: size.height, alignment: .topLeading)
          .opacity(box == nil ? 0 : 1)
          .onGeometryChange(for: CGRect.self) {
            $0.frame(in: .named(space))
          } action: {
            box = $0
          }
          .animation(DeskMotion.hover, value: map.selection)

          if !store.floating.isEmpty { floating(store, after: workspace.panes.count) }

          PaneKeyLegend().frame(maxWidth: 980)
        }
        .padding(.horizontal, 24)
      }
      .frame(width: proxy.size.width, height: proxy.size.height)
      .coordinateSpace(.named(space))
    }
    .ignoresSafeArea()
    .background { PaneMapKeys(map: map) }
    .onChange(of: box != nil, initial: true) { _, placed in
      guard placed, !settled else { return }

      withAnimation(DeskMotion.panel(still: still)) { settled = true }
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Pane map")
    .accessibilityAddTraits(.isModal)
  }

  private func floating(_ store: PaneStore, after docked: Int) -> some View {
    HStack(spacing: Self.gap) {
      ForEach(Array(store.floating.enumerated()), id: \.element.pane) { at, floated in
        if let model = store.models[floated.pane] {
          PaneMapTile(
            number: docked + at + 1, face: app.face(of: model), focused: store.keyed == floated.pane,
            selected: floated.pane == map.selection, floating: true
          ) {
            map.go(to: floated.pane)
          }
          .frame(width: Self.floatingTile.width, height: Self.floatingTile.height)
          .onContinuousHover(coordinateSpace: .global) { hovered($0, over: floated.pane) }
        }
      }
    }
    .opacity(settled ? 1 : 0)
  }

  // oxlint-disable-next-line visor/comments -- SwiftUI reports a hover when a view moves under a still pointer
  /// A tile that moves under a pointer that is standing still reports a hover too, as when a pane closes from
  /// the map, so only a pointer that has itself moved picks a tile.
  private func hovered(_ phase: HoverPhase, over pane: PaneID) {
    guard case .active(let at) = phase else { return }

    if settled, let pointer, pointer != at, map.selection != pane { map.select(pane) }

    pointer = at
  }

  private static func size(in window: CGSize, room: CGSize) -> CGSize {
    let aspect = room.width > 0 && room.height > 0 ? room.height / room.width : 0.6
    let width = min(max(window.width * 0.53, 560), 1200, window.width - 48)
    let height = min(width * aspect, window.height * 0.62)

    return CGSize(width: height / aspect, height: height)
  }
}
