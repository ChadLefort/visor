import SwiftUI
import VisorKit

struct HomeEditor: View {
  @Environment(AppModel.self) private var app
  @Environment(\.undoManager) private var undo
  let edits: HomeEdits
  @State private var picked: String?
  @State private var dragged: Dragged?
  @FocusState private var focused: Bool

  private struct Dragged {
    let id: String
    let box: HomeBox
  }

  private static let space = "home-editor"
  private static let spareRows = 3
  private static let keyPause = Duration.milliseconds(600)
  private static let inspectorRoom = HomeInspector.width + Space.lg
  private static let margin = Space.pageMargin

  var body: some View {
    GeometryReader { space in
      ScrollView {
        stage(room: max(0, space.size.width - Self.margin * 2 - Self.inspectorRoom))
          .padding(Self.margin)
          .padding(.trailing, Self.inspectorRoom)
          .frame(maxWidth: .infinity)
      }
      .scrollEdgeFades()
    }
    .focusable()
    .focusEffectDisabled()
    .focused($focused)
    .onKeyPress(keys: [.upArrow, .downArrow, .leftArrow, .rightArrow], phases: [.down, .repeat], action: step)
    .onKeyPress(keys: [.delete, .deleteForward]) { _ in
      guard let picked else { return .ignored }

      remove(picked)

      return .handled
    }
    .overlay(alignment: .topTrailing) {
      HomeInspector(
        cards: cards, picked: cards.first { $0.id == picked }, place: place, change: { save($0, "Change Card") },
        remove: remove, add: add, moveRing: { edits.move($0, in: app, undo: undo) }
      )
      .frame(width: HomeInspector.width)
      .padding([.top, .trailing, .bottom], Space.lg)
    }
    .task { await app.homeSources.loadServers() }
    .onAppear { focused = true }
    .onDisappear { edits.flush(app) }
  }

  private var cards: [HomeCard] { edits.cards(app) }

  private func stage(room: CGFloat) -> some View {
    let shown = dragged.map { HomeGrid.put(cards, id: $0.id, in: $0.box) } ?? cards
    let rows = (shown.compactMap { $0.box.map { $0.y + $0.h } }.max() ?? 0) + Self.spareRows
    let width = max(room, HomeGridLayout.wide)
    let height = HomeGridLayout.height(rows)
    let scale = room / width

    return ZStack(alignment: .topLeading) {
      GridCells(rows: rows).contentShape(.rect).onTapGesture { picked = nil }

      HomeGridLayout(boxes: shown.compactMap(\.box)) {
        ForEach(shown) { card in
          EditedCard(
            card: card, picked: card.id == picked, moves: drag(card.id, width: width, resizing: false),
            resizes: drag(card.id, width: width, resizing: true)
          ) {
            pick(card.id)
          } remove: {
            remove(card.id)
          }
          .zIndex(card.id == dragged?.id ? 1 : 0)
        }
      }
      .animation(DeskMotion.panel(), value: shown)
    }
    .frame(width: width, height: height, alignment: .topLeading)
    .coordinateSpace(.named(Self.space))
    .scaleEffect(scale, anchor: .topLeading)
    .frame(width: room, height: height * scale, alignment: .topLeading)
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  private func drag(_ id: String, width: CGFloat, resizing: Bool) -> some Gesture {
    DragGesture(minimumDistance: 4, coordinateSpace: .named(Self.space))
      .onChanged { value in
        guard let box = cards.first(where: { $0.id == id })?.box else { return }

        let pitch = HomeGridLayout.pitch(width)
        let x = Int((value.translation.width / pitch.width).rounded())
        let y = Int((value.translation.height / pitch.height).rounded())

        let next = resizing ? box.sized(x, y) : box.moved(x, y)

        if let dragged, dragged.box != next { Haptics.alignment() }

        pick(id)
        dragged = Dragged(id: id, box: next)
      }
      .onEnded { _ in
        if let dragged { place(dragged.id, dragged.box) }

        dragged = nil
      }
  }

  private func step(_ press: KeyPress) -> KeyPress.Result {
    guard let card = cards.first(where: { $0.id == picked }), let box = card.box else { return .ignored }

    let (x, y) =
      switch press.key {
      case .leftArrow: (-1, 0)
      case .rightArrow: (1, 0)
      case .upArrow: (0, -1)
      default: (0, 1)
      }
    let next = press.modifiers.contains(.shift) ? box.sized(x, y) : box.moved(x, y)

    edits.save(HomeGrid.put(cards, id: card.id, in: next), in: app, after: Self.keyPause)

    return .handled
  }

  private func pick(_ id: String) {
    picked = id
    focused = true
  }

  private func place(_ id: String, _ box: HomeBox) { save(HomeGrid.put(cards, id: id, in: box), "Move Card") }

  private func remove(_ id: String) {
    save(HomeGrid.remove(cards, id: id), "Remove Card")
    if picked == id { picked = nil }
  }

  private func add(_ kind: HomeCard.Kind) {
    let system = HomeGrid.nextSystem(cards, kind, systems: app.homeSources.servers?.systems.map(\.id) ?? [])
    let before = Set(cards.map(\.id))

    guard let added = HomeGrid.add(cards, kind: kind, system: system) else { return }

    save(added, "Add Card")
    picked = added.first { !before.contains($0.id) }?.id
  }

  private func save(_ next: [HomeCard], _ name: String) { edits.change(next, name, in: app, undo: undo) }
}

extension HomeBox {
  func moved(_ x: Int, _ y: Int) -> HomeBox { HomeBox(x: self.x + x, y: self.y + y, w: w, h: h) }

  func sized(_ w: Int, _ h: Int) -> HomeBox {
    HomeBox(
      x: x, y: y, w: min(max(1, self.w + w), HomeGrid.columns - x), h: min(max(1, self.h + h), HomeGrid.cardRows))
  }
}

private struct GridCells: View {
  let rows: Int

  var body: some View {
    let color = Palette.borderSubtle

    Canvas { context, size in
      let pitch = HomeGridLayout.pitch(size.width)

      for line in 0..<rows {
        for column in 0..<HomeGrid.columns {
          let cell = CGRect(
            x: CGFloat(column) * pitch.width, y: CGFloat(line) * pitch.height,
            width: pitch.width - HomeGridLayout.gap, height: HomeGridLayout.row)

          context.stroke(
            Path(roundedRect: cell.insetBy(dx: 0.5, dy: 0.5), cornerRadius: 10), with: .color(color),
            style: StrokeStyle(lineWidth: 1, dash: [4, 3]))
        }
      }
    }
    .accessibilityHidden(true)
  }
}

private struct EditedCard<Moves: Gesture, Resizes: Gesture>: View {
  let card: HomeCard
  let picked: Bool
  let moves: Moves
  let resizes: Resizes
  let pick: () -> Void
  let remove: () -> Void
  @State private var hovering = false

  var body: some View {
    HomeCardView(card: card)
      .environment(\.homeCardEditing, true)
      .allowsHitTesting(false)
      .accessibilityHidden(true)
      .overlay {
        Color.clear
          .contentShape(.rect)
          .onTapGesture(perform: pick)
          .gesture(moves)
          .pointerStyle(.grabIdle)
          .accessibilityElement()
          .accessibilityLabel(label)
          .accessibilityAddTraits(picked ? [.isButton, .isSelected] : .isButton)
          .accessibilityAction(.default, pick)
      }
      .overlay {
        RoundedRectangle(cornerRadius: CardLook.radius, style: .continuous).strokeBorder(Palette.accent, lineWidth: 2)
          .opacity(
            picked ? 1 : 0
          )
          .allowsHitTesting(false)
      }
      .shadow(color: .black.opacity(picked ? 0.35 : 0), radius: 12, y: 6)
      .overlay(alignment: .topTrailing) {
        Button("Remove \(card.kind.title)", systemImage: "xmark", action: remove)
          .labelStyle(.iconOnly)
          .buttonStyle(.plain)
          .font(.system(size: 9, weight: .semibold))
          .foregroundStyle(Palette.muted)
          .frame(width: HomeRoom.removeButton, height: HomeRoom.removeButton)
          .background(Palette.text.opacity(0.08), in: .circle)
          .contentShape(.circle)
          .hint("Remove \(card.kind.title)")
          .padding(.top, HomeRoom.padding + (HomeRoom.header - HomeRoom.removeButton) / 2)
          .padding(.trailing, HomeRoom.side)
      }
      .overlay(alignment: .bottomTrailing) {
        ResizeCorner()
          .stroke(Palette.accent, style: StrokeStyle(lineWidth: 3, lineCap: .round))
          .frame(width: 14, height: 14)
          .padding(8)
          .contentShape(.rect)
          .highPriorityGesture(resizes)
          .pointerStyle(.frameResize(position: .bottomTrailing))
          .opacity(picked || hovering ? 1 : 0)
          .accessibilityHidden(true)
      }
      .onHover { hovering = $0 }
      .itemActions { Button("Remove from Home", systemImage: "minus.circle", role: .destructive, action: remove) }
  }

  private var label: String {
    guard let box = card.box else { return card.kind.title }

    return "\(card.kind.title), \(box.w) wide and \(box.h) tall at column \(box.x + 1), row \(box.y + 1)"
  }
}

nonisolated private struct ResizeCorner: Shape {
  func path(in rect: CGRect) -> Path {
    var path = Path()

    path.move(to: CGPoint(x: rect.maxX, y: rect.minY))
    path.addQuadCurve(
      to: CGPoint(x: rect.minX, y: rect.maxY), control: CGPoint(x: rect.maxX, y: rect.maxY))

    return path
  }
}
