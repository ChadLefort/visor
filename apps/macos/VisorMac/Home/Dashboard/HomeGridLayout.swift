import SwiftUI
import VisorKit

struct HomeGridLayout: Layout {
  static let row: CGFloat = DesktopLayout.shared.home.row
  static let gap: CGFloat = DesktopLayout.shared.home.gap
  static let wide: CGFloat = DesktopLayout.shared.home.wide

  let boxes: [HomeBox]
  var row = Self.row

  @MainActor static func width(in pane: CGFloat) -> CGFloat {
    min(DesktopLayout.shared.home.widest, pane - Space.lg * 2)
  }

  static func height(_ rows: Int) -> CGFloat {
    CGFloat(rows) * row + CGFloat(max(0, rows - 1)) * gap
  }

  static func axis(_ boxes: [HomeBox], width: CGFloat) -> Axis? {
    if width < wide { return .vertical }

    return Set(boxes.map(\.y)).count == 1 ? .horizontal : nil
  }

  static func pitch(_ width: CGFloat) -> CGSize {
    CGSize(width: (width + gap) / CGFloat(HomeGrid.columns), height: row + gap)
  }

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let width = proposal.replacingUnspecifiedDimensions().width

    return CGSize(width: width, height: height(width))
  }

  func height(_ width: CGFloat) -> CGFloat { frames(width).map(\.maxY).max() ?? 0 }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    for (subview, frame) in zip(subviews, frames(bounds.width)) {
      subview.place(
        at: CGPoint(x: bounds.minX + frame.minX, y: bounds.minY + frame.minY), proposal: ProposedViewSize(frame.size))
    }
  }

  private func frames(_ width: CGFloat) -> [CGRect] {
    guard width >= Self.wide else { return stacked(width) }

    let pitch = CGSize(width: Self.pitch(width).width, height: row + Self.gap)

    return boxes.map { box in
      CGRect(
        x: CGFloat(box.x) * pitch.width, y: CGFloat(box.y) * pitch.height,
        width: CGFloat(box.w) * pitch.width - Self.gap, height: CGFloat(box.h) * pitch.height - Self.gap)
    }
  }

  private func stacked(_ width: CGFloat) -> [CGRect] {
    var top: CGFloat = 0

    return boxes.map { box in
      let frame = CGRect(x: 0, y: top, width: width, height: Self.height(box.h))

      top = frame.maxY + Self.gap

      return frame
    }
  }
}

extension HomeGrid {
  /// The cards in a new order of those Home shows; the others stay where they are.
  static func arranged(_ cards: [HomeCard], as order: [String]) -> [HomeCard] {
    let shown = cards.filter { order.contains($0.id) }
    let hidden = cards.filter { !order.contains($0.id) }
    let ids = shown.map(\.id)

    guard order != ids else { return cards }

    if let traded = traded(shown, as: order, around: hidden) {
      return hidden.isEmpty ? traded : phoneOrder(traded + hidden)
    }

    guard let moved = order.first(where: { id in order.filter { $0 != id } == ids.filter { $0 != id } }),
      let index = order.firstIndex(of: moved)
    else { return cards }

    let others = cards.map(\.id).filter { $0 != moved }
    let before = index == 0 ? nil : others.firstIndex(of: order[index - 1])

    return move(cards, id: moved, to: before.map { $0 + 1 } ?? 0)
  }

  private static func cells(_ box: HomeBox) -> [Int] {
    (box.y..<box.y + box.h).flatMap { y in (box.x..<box.x + box.w).map { y * columns + $0 } }
  }

  private static func traded(_ cards: [HomeCard], as order: [String], around hidden: [HomeCard]) -> [HomeCard]? {
    let byID = Dictionary(cards.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
    var taken = Set(hidden.compactMap(\.box).flatMap(cells))
    var traded: [HomeCard] = []

    for (id, slot) in zip(order, cards) {
      guard let card = byID[id], let size = card.box, let at = slot.box, at.x + size.w <= columns,
        at.y + size.h <= rows
      else { return nil }

      let box = HomeBox(x: at.x, y: at.y, w: size.w, h: size.h)
      let cells = cells(box)

      guard taken.isDisjoint(with: cells), let placed = card.at(box) else { return nil }

      taken.formUnion(cells)
      traded.append(placed)
    }

    return traded.count == cards.count ? traded : nil
  }

  static func put(_ cards: [HomeCard], id: String, in box: HomeBox) -> [HomeCard] {
    guard let card = cards.first(where: { $0.id == id }) else { return cards }

    guard let moved = card.at(box) else { return cards }

    let settled = show(cards.map { $0.id == id ? moved : $0 }, id: id, card.shows)

    guard card.fields["shows"] == nil else { return settled }

    return settled.compactMap { $0.id == id ? HomeCard(.object($0.fields.filter { $0.key != "shows" })) : $0 }
  }
}

extension HomeCard {
  fileprivate func at(_ box: HomeBox) -> HomeCard? {
    let sides: [String: JSONValue] = [
      "x": .number(Double(box.x)), "y": .number(Double(box.y)), "w": .number(Double(box.w)),
      "h": .number(Double(box.h)),
    ]

    return HomeCard(.object(fields.merging(sides) { $1 }))
  }
}

extension HomeCard.Kind {
  var place: (title: String, route: Route)? {
    switch self {
    case .needs: ("Needs you", .needsYou)
    case .today: ("Calendar", .calendar)
    case .todos: ("Todos", .todos)
    case .working: ("Work", .work)
    case .server, .containers: ("Servers", .servers)
    case .weather, .clock: nil
    }
  }
}
