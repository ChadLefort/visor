import SwiftUI
import VisorKit

struct FrameGridCanvas: View {
  let view: FrameSettingsView
  let screen: String
  let page: Int
  let live: FrameLive
  let catalog: FrameEntityCatalog?
  let photo: NSImage?
  let picked: String?
  let onPick: (String?) -> Void
  let onLayout: (FrameLayout, String) -> Void
  let onDrop: (String, (x: Int, y: Int)) -> Void

  @State private var selectedArea: String?
  @State private var dragged: FrameCard?
  @State private var dropTargeted = false
  @FocusState private var focused: Bool

  private static let space = "frame-grid-canvas"
  private static var stageW: CGFloat { CGFloat(FrameRules.server.grid.columns * FrameRules.server.grid.cell) }
  private static var stageH: CGFloat { CGFloat(FrameRules.server.grid.rows * FrameRules.server.grid.cell) }

  var body: some View {
    let layout = view.layout

    if screen == FrameEditor.nightScreen {
      VStack(spacing: 10) {
        FrameStageView(night: true) { EmptyView() }
        Text("At night the frame shows only a dim clock.")
          .font(.system(size: 13))
          .foregroundStyle(Palette.dim)
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
    } else {
      let idle = screen == FrameEditor.idleScreen
      let tab = layout.tabs.first { $0.id == screen }
      let chips: [FrameRoomChip] =
        if let tab, tab.areaChips {
          FrameEditor.tabAreas(FrameEditor.tabCards(tab), catalog: catalog, icons: layout.areaIcons)
        } else {
          []
        }
      let baseCards = FrameEditor.screenCards(layout, screen: screen, page: page)
      let packed: [FrameCard]? =
        if let tab, let selectedArea {
          roomCards(tab: tab, area: selectedArea)
        } else {
          nil
        }
      let cards = packed ?? baseCards
      let disabled = packed != nil

      VStack(spacing: 10) {
        FrameStageView(
          photo: idle ? photo : nil,
          panelOpacity: idle && photo != nil ? layout.panelOpacity : nil,
          panelBlur: idle && photo != nil ? layout.panelBlur : nil,
          tabs: idle
            ? nil
            : layout.tabs.map { FrameStageTab(id: $0.id, title: $0.title, icon: $0.icon, on: $0.id == screen) },
          weather: live.weather?.now,
          chips: chips,
          selectedArea: selectedArea,
          onArea: { next in
            selectedArea = next
            onPick(nil)
          }
        ) {
          gridBody(
            cards: cards,
            idle: idle,
            center: tab?.center == true,
            hasChips: !chips.isEmpty,
            disabled: disabled
          )
        }

        if packed != nil {
          Text("This is how the frame packs this room's cards. Pick All to move them.")
            .font(.system(size: 13))
            .foregroundStyle(Palette.dim)
        }

        Text(
          "Drag a card to move it, or its corner to resize it. Arrow keys move the picked card, Shift and arrows resize it."
        )
        .font(.system(size: 13))
        .foregroundStyle(Palette.dim)
        .multilineTextAlignment(.center)
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .focusable()
      .focusEffectDisabled()
      .focused($focused)
      .onKeyPress(keys: [.upArrow, .downArrow, .leftArrow, .rightArrow], phases: [.down, .repeat]) { press in
        guard !disabled else { return .ignored }
        return stepCard(press, cards: cards, idle: idle, center: tab?.center == true)
      }
      .onKeyPress(keys: [.delete, .deleteForward]) { _ in
        guard !disabled, let picked, cards.contains(where: { $0.id == picked }) else { return .ignored }
        removeCard(picked, cards: cards)
        return .handled
      }
      .onKeyPress(.escape) {
        guard picked != nil else { return .ignored }
        onPick(nil)
        return .handled
      }
      .onKeyPress(characters: CharacterSet(charactersIn: "jk")) { press in
        guard press.modifiers.isEmpty, !cards.isEmpty else { return .ignored }
        return cyclePicked(by: press.characters == "j" ? 1 : -1, cards: cards)
      }
      .onChange(of: screen) { _, _ in
        selectedArea = nil
        dragged = nil
      }
    }
  }

  private func gridBody(
    cards: [FrameCard],
    idle: Bool,
    center: Bool,
    hasChips: Bool,
    disabled: Bool
  ) -> some View {
    let shown = cards.map { card in card.id == dragged?.id ? (dragged ?? card) : card }
    let clashes = FrameEditor.overlapping(shown)
    let offset =
      center ? FrameEditor.centerOffset(shown, top: FrameEditor.firstRow(idle: idle)) : FrameOffset(x: 0, y: 0)
    let cellW: CGFloat = hasChips ? CGFloat(FrameRules.server.chipsCell.width) : CGFloat(FrameRules.server.grid.cell)
    let cellH: CGFloat = hasChips ? CGFloat(FrameRules.server.chipsCell.height) : CGFloat(FrameRules.server.grid.cell)
    let gridW = cellW * CGFloat(FrameRules.server.grid.columns)
    let gridH = cellH * CGFloat(FrameRules.server.grid.rows)
    let originX: CGFloat = hasChips ? 8 : 0
    let originY: CGFloat = hasChips ? 72 : 0

    return ZStack(alignment: .topLeading) {
      Color.clear
        .contentShape(.rect)
        .onTapGesture {
          onPick(nil)
          focused = true
        }

      FrameGridLines(columns: FrameRules.server.grid.columns, rows: FrameRules.server.grid.rows)
        .frame(width: gridW, height: gridH)
        .offset(x: offset.x * cellW, y: offset.y * cellH)
        .allowsHitTesting(false)

      ForEach(shown) { card in
        gridCardView(
          card: card,
          cards: cards,
          clashes: clashes,
          offset: offset,
          cellW: cellW,
          cellH: cellH,
          idle: idle,
          center: center,
          hasChips: hasChips,
          disabled: disabled
        )
      }

      if dropTargeted {
        Rectangle()
          .strokeBorder(Palette.accent, style: StrokeStyle(lineWidth: 6, dash: [14, 10]))
          .allowsHitTesting(false)
      }
    }
    .frame(width: gridW, height: gridH, alignment: .topLeading)
    .coordinateSpace(.named(Self.space))
    .dropDestination(for: String.self) { items, location in
      guard !disabled, let kind = items.first else { return false }
      let cell = (
        x: Int(floor(location.x / max(1, cellW))),
        y: Int(floor(location.y / max(1, cellH)))
      )
      onDrop(kind, cell)
      return true
    } isTargeted: { targeted in
      dropTargeted = !disabled && targeted
    }
    .offset(x: originX, y: originY)
  }

  private func gridCardView(
    card: FrameCard,
    cards: [FrameCard],
    clashes: Set<String>,
    offset: FrameOffset,
    cellW: CGFloat,
    cellH: CGFloat,
    idle: Bool,
    center: Bool,
    hasChips: Bool,
    disabled: Bool
  ) -> some View {
    let entity = catalog?.entities.first { $0.id == card.entity }
    let name = card.title ?? FrameEditor.cardName(card, catalog: catalog, systems: live.servers?.systems ?? [])

    return FrameGridCard(
      card: card,
      entity: entity,
      name: name,
      live: live,
      chips: hasChips,
      picked: card.id == picked,
      overlap: clashes.contains(card.id),
      disabled: disabled,
      moveGesture: dragGesture(
        card: card, cards: cards, cellW: cellW, cellH: cellH, mode: .move, idle: idle, center: center,
        disabled: disabled
      ),
      resizeGesture: dragGesture(
        card: card, cards: cards, cellW: cellW, cellH: cellH, mode: .resize, idle: idle, center: center,
        disabled: disabled
      ),
      onPick: {
        onPick(card.id)
        focused = true
      },
      onRemove: { removeCard(card.id, cards: cards) }
    )
    .frame(width: CGFloat(card.w) * cellW, height: CGFloat(card.h) * cellH)
    .offset(x: (CGFloat(card.x) + offset.x) * cellW, y: (CGFloat(card.y) + offset.y) * cellH)
    .zIndex(card.id == dragged?.id ? 2 : card.id == picked ? 1 : 0)
  }

  private func dragGesture(
    card: FrameCard,
    cards: [FrameCard],
    cellW: CGFloat,
    cellH: CGFloat,
    mode: FrameGridEditMode,
    idle: Bool,
    center: Bool,
    disabled: Bool
  ) -> some Gesture {
    DragGesture(minimumDistance: 4, coordinateSpace: .named(Self.space))
      .onChanged { value in
        guard !disabled else { return }
        guard let origin = cards.first(where: { $0.id == card.id }) else { return }

        let dx = Double(value.translation.width / max(1, cellW))
        let dy = Double(value.translation.height / max(1, cellH))
        let next = FrameEditor.dragCard(
          cards,
          card: origin,
          dx: dx,
          dy: dy,
          mode: mode,
          idle: idle,
          center: center
        )

        if let dragged, dragged.x != next.x || dragged.y != next.y || dragged.w != next.w || dragged.h != next.h {
          Haptics.alignment()
        }

        if picked != card.id { onPick(card.id) }
        focused = true
        dragged = next
      }
      .onEnded { _ in
        guard !disabled else { return }
        if let final = dragged {
          commitMoved(final, cards: cards)
        }
        dragged = nil
      }
  }

  private func stepCard(_ press: KeyPress, cards: [FrameCard], idle: Bool, center: Bool) -> KeyPress.Result {
    guard let picked, let origin = cards.first(where: { $0.id == picked }) else { return .ignored }

    let (dx, dy) =
      switch press.key {
      case .leftArrow: (-1, 0)
      case .rightArrow: (1, 0)
      case .upArrow: (0, -1)
      default: (0, 1)
      }
    let mode: FrameGridEditMode = press.modifiers.contains(.shift) ? .resize : .move
    let next = FrameEditor.dragCard(
      cards, card: origin, dx: Double(dx), dy: Double(dy), mode: mode, idle: idle, center: center)
    commitMoved(next, cards: cards)
    return .handled
  }

  private func cyclePicked(by step: Int, cards: [FrameCard]) -> KeyPress.Result {
    if let picked, let at = cards.firstIndex(where: { $0.id == picked }) {
      let next = (at + step + cards.count) % cards.count
      onPick(cards[next].id)
    } else {
      onPick(step > 0 ? cards.first?.id : cards.last?.id)
    }
    return .handled
  }

  private func commitMoved(_ moved: FrameCard, cards: [FrameCard]) {
    guard let existing = cards.first(where: { $0.id == moved.id }), existing != moved else { return }

    let updated = cards.map { $0.id == moved.id ? moved : $0 }
    let label = moved.title ?? FrameEditor.cardName(moved, catalog: catalog, systems: live.servers?.systems ?? [])
    onLayout(FrameEditor.withCards(view.layout, screen: screen, cards: updated, page: page), "Moved \(label).")
  }

  private func removeCard(_ id: String, cards: [FrameCard]) {
    let whereName =
      screen == FrameEditor.idleScreen
      ? "Photos"
      : (view.layout.tabs.first { $0.id == screen }?.title ?? "Night")
    let updated = cards.filter { $0.id != id }
    if picked == id { onPick(nil) }
    onLayout(
      FrameEditor.withCards(view.layout, screen: screen, cards: updated, page: page),
      "Removed a card from \(whereName)."
    )
  }

  private func roomCards(tab: FrameScreen, area: String) -> [FrameCard] {
    let shown = FrameEditor.tabCards(tab).filter { card in
      guard let id = card.entity else { return false }
      return catalog?.entities.first { $0.id == id }?.area == area
    }
    return FrameEditor.packCards(shown).first ?? []
  }
}

private struct FrameGridLines: View {
  let columns: Int
  let rows: Int

  var body: some View {
    let stroke = Palette.borderSubtle

    Canvas { context, size in
      let colW = size.width / CGFloat(columns)
      let rowH = size.height / CGFloat(rows)
      let style = StrokeStyle(lineWidth: 1, dash: [4, 4])

      for col in 1...columns {
        let x = CGFloat(col) * colW - 0.5
        var path = Path()
        path.move(to: CGPoint(x: x, y: 0))
        path.addLine(to: CGPoint(x: x, y: size.height))
        context.stroke(path, with: .color(stroke), style: style)
      }

      for row in 1...rows {
        let y = CGFloat(row) * rowH - 0.5
        var path = Path()
        path.move(to: CGPoint(x: 0, y: y))
        path.addLine(to: CGPoint(x: size.width, y: y))
        context.stroke(path, with: .color(stroke), style: style)
      }
    }
  }
}

private struct FrameGridCard<MoveGesture: Gesture, ResizeGesture: Gesture>: View {
  let card: FrameCard
  let entity: FrameEntityOption?
  let name: String
  let live: FrameLive
  let chips: Bool
  let picked: Bool
  let overlap: Bool
  let disabled: Bool
  let moveGesture: MoveGesture
  let resizeGesture: ResizeGesture
  let onPick: () -> Void
  let onRemove: () -> Void
  @State private var hovering = false

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 16, style: .continuous)

    FrameCardFaceView(card: card, name: name, option: entity, live: live, chips: chips)
      .allowsHitTesting(false)
      .overlay {
        if overlap {
          shape.fill(Palette.red.opacity(0.22)).allowsHitTesting(false)
        }
      }
      .overlay {
        if overlap {
          shape.strokeBorder(Palette.red, lineWidth: 4).allowsHitTesting(false)
        } else if picked {
          shape.strokeBorder(Palette.accent, lineWidth: 4).allowsHitTesting(false)
        }
      }
      .overlay {
        Color.clear
          .contentShape(.rect)
          .onTapGesture(perform: onPick)
          .gesture(moveGesture)
          .pointerStyle(disabled ? .default : .grabIdle)
          .accessibilityElement()
          .accessibilityLabel(accessibilityLabel)
          .accessibilityAddTraits(picked ? [.isButton, .isSelected] : .isButton)
          .accessibilityAction(.default, onPick)
      }
      .overlay(alignment: .bottomTrailing) {
        if !disabled {
          FrameResizeCorner()
            .stroke(Palette.accent, style: StrokeStyle(lineWidth: 4, lineCap: .round))
            .frame(width: 22, height: 22)
            .padding(8)
            .contentShape(.rect.inset(by: -10))
            .highPriorityGesture(resizeGesture)
            .pointerStyle(.frameResize(position: .bottomTrailing))
            .opacity(picked || hovering ? 1 : 0)
            .accessibilityHidden(true)
        }
      }
      .padding(8)
      .onHover { hovering = $0 }
      .contextMenu {
        if !disabled {
          Button("Remove card", role: .destructive, action: onRemove)
        }
      }
  }

  private var accessibilityLabel: String {
    let variant = FrameCardMetrics.cardVariant(card, chips: chips)
    var parts = [name, "\(card.w) by \(card.h) cells at column \(card.x + 1), row \(card.y + 1)"]
    if let variant { parts.append(variant) }
    if overlap { parts.append("overlapping another card") }
    return parts.joined(separator: ", ")
  }
}

nonisolated private struct FrameResizeCorner: Shape {
  func path(in rect: CGRect) -> Path {
    var path = Path()
    path.move(to: CGPoint(x: rect.maxX, y: rect.minY))
    path.addQuadCurve(
      to: CGPoint(x: rect.minX, y: rect.maxY),
      control: CGPoint(x: rect.maxX, y: rect.maxY)
    )
    return path
  }
}
