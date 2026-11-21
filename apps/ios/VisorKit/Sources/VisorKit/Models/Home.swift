import Foundation

/// A card's box on Home's grid, in cells.
public struct HomeBox: Sendable, Hashable {
  public var x: Int
  public var y: Int
  public var w: Int
  public var h: Int

  public init(x: Int, y: Int, w: Int, h: Int) {
    self.x = x
    self.y = y
    self.w = w
    self.h = h
  }

  func overlaps(_ other: HomeBox) -> Bool {
    x < other.x + other.w && other.x < x + w && y < other.y + other.h && other.y < y + h
  }
}

/// One of Home's cards as Settings keeps it, `HomeCardSchema`. Fields this build doesn't read stay as
/// they came, so saving the list keeps them.
public struct HomeCard: Sendable, Hashable, Identifiable {
  public enum Kind: String, CaseIterable, Sendable {
    case needs, today, todos, working, weather, clock, server, containers
  }

  /// What a weather card shows.
  public enum Shows: String, CaseIterable, Sendable {
    case now, hourly, daily
  }

  public private(set) var fields: [String: JSONValue]

  public var id: String { fields["id"]?.string ?? "" }
  public var kind: Kind { fields["kind"]?.string.flatMap(Kind.init) ?? .needs }

  /// A card as saved, or nil when it isn't one this build can show.
  public init?(_ value: JSONValue) {
    guard let object = value.object, let id = object["id"]?.string, Self.validID(id),
      object["kind"]?.string.flatMap(Kind.init) != nil
    else { return nil }

    fields = object
  }

  public init(id: String, kind: Kind) {
    fields = ["id": .string(id), "kind": .string(kind.rawValue)]
  }

  public var json: JSONValue { .object(fields) }

  public var shows: Shows {
    get { fields["shows"]?.string.flatMap(Shows.init) ?? .now }
    set { fields["shows"] = .string(newValue.rawValue) }
  }

  /// A server card's Beszel system; none is the first Beszel lists.
  public var system: String? {
    get { fields["system"]?.string }
    set { fields["system"] = newValue.map { .string($0) } }
  }

  /// Its box when it has all four of x, y, w and h as numbers.
  public var box: HomeBox? {
    guard let x = fields["x"]?.number, let y = fields["y"]?.number, let w = fields["w"]?.number,
      let h = fields["h"]?.number, [x, y, w, h].allSatisfy(\.isFinite)
    else { return nil }

    return HomeBox(x: Int(x.rounded()), y: Int(y.rounded()), w: Int(w.rounded()), h: Int(h.rounded()))
  }

  // Columns of three it spanned before Home had a grid.
  var width: Int { fields["width"]?.number.map { Int($0) }.map { min(max($0, 1), 3) } ?? 1 }

  func placed(_ box: HomeBox) -> HomeCard {
    var card = self

    card.fields["x"] = .number(Double(box.x))
    card.fields["y"] = .number(Double(box.y))
    card.fields["w"] = .number(Double(box.w))
    card.fields["h"] = .number(Double(box.h))

    return card
  }

  static func validID(_ id: String) -> Bool {
    (1...40).contains(id.count)
      && id.unicodeScalars.allSatisfy {
        $0.isASCII && (CharacterSet.alphanumerics.contains($0) || $0 == "_" || $0 == "-")
      }
  }

  /// Home before the owner customizes it: what needs them, the rest of today and todos.
  public static let defaults = [
    HomeCard(id: "needs", kind: .needs), HomeCard(id: "today", kind: .today), HomeCard(id: "todos", kind: .todos),
  ]

  /// Home's cards as saved, each id once; the defaults while the owner hasn't arranged them.
  public static func cards(_ saved: [JSONValue]?) -> [HomeCard] {
    guard let saved else { return defaults }

    var ids = Set<String>()

    return Array(
      saved.compactMap(HomeCard.init).filter { ids.insert($0.id).inserted }.prefix(HomeGrid.most))
  }
}

/// Home's grid, as `home-grid.ts` lays it: 12 columns, cards placed in boxes, and a phone stacking them
/// in reading order. Customize Home edits the same boxes, so the desktop's layout follows the phone's
/// order.
public enum HomeGrid {
  public static let columns = 12
  public static let cardRows = 12
  public static let most = 24
  public static let rows = most * cardRows

  public enum Preset: String, CaseIterable, Sendable { case small, medium, large }

  public struct Size: Sendable, Hashable {
    public let w: Int
    public let h: Int
  }

  private static func sizes(_ small: (Int, Int), _ medium: (Int, Int), _ large: (Int, Int)) -> [Preset: Size] {
    [
      .small: Size(w: small.0, h: small.1), .medium: Size(w: medium.0, h: medium.1),
      .large: Size(w: large.0, h: large.1),
    ]
  }

  /// The sizes a card snaps to, in cells.
  public static func presets(_ kind: HomeCard.Kind, shows: HomeCard.Shows = .now) -> [Preset: Size] {
    switch kind {
    case .needs, .today, .todos, .working: sizes((4, 3), (5, 6), (6, 9))
    case .clock: sizes((3, 2), (5, 3), (8, 4))
    case .server, .containers: kind == .server ? sizes((4, 3), (5, 4), (6, 5)) : sizes((4, 3), (5, 4), (6, 6))
    case .weather:
      switch shows {
      case .now: sizes((3, 2), (4, 3), (6, 6))
      case .hourly: sizes((8, 3), (10, 4), (12, 5))
      case .daily: sizes((8, 3), (10, 5), (12, 6))
      }
    }
  }

  static func medium(_ card: HomeCard) -> Size { presets(card.kind, shows: card.shows)[.medium] ?? Size(w: 4, h: 6) }

  static func clamp(_ box: HomeBox) -> HomeBox {
    let w = min(max(box.w, 1), columns)
    let h = min(max(box.h, 1), cardRows)

    return HomeBox(x: min(max(box.x, 0), columns - w), y: min(max(box.y, 0), rows - h), w: w, h: h)
  }

  private static func scan(_ taken: [HomeBox], _ size: Size, from: (x: Int, y: Int)) -> (x: Int, y: Int)? {
    var y = from.y

    while y + size.h <= rows {
      var x = y == from.y ? from.x : 0

      while x + size.w <= columns {
        if !taken.contains(where: { $0.overlaps(HomeBox(x: x, y: y, w: size.w, h: size.h)) }) { return (x, y) }

        x += 1
      }

      y += 1
    }

    return nil
  }

  /// The first free spot, row by row from `from`, where a card of this size fits beside the others.
  static func findSpot(_ taken: [HomeBox], _ size: Size, from: (x: Int, y: Int) = (0, 0)) -> (x: Int, y: Int) {
    let fits = Size(w: min(max(size.w, 1), columns), h: min(max(size.h, 1), cardRows))

    return scan(taken, fits, from: from) ?? scan(taken, fits, from: (0, 0)) ?? (0, rows - fits.h)
  }

  /// Every card with a box: its own, inside the grid, or packed in list order as Home showed them
  /// before the grid.
  static func place(_ cards: [HomeCard]) -> [HomeCard] {
    let boxes = cards.map { $0.box.map(clamp) }
    var taken = boxes.compactMap { $0 }
    var row = (x: 0, top: 0, bottom: 0)

    return zip(cards, boxes).map { card, boxed in
      if let boxed { return card.placed(boxed) }

      let size = Size(w: card.width * (columns / 3), h: medium(card).h)

      if row.x + size.w > columns { row = (0, row.bottom, row.bottom) }

      let wanted = HomeBox(x: row.x, y: row.top, w: size.w, h: size.h)
      let spot: (x: Int, y: Int) =
        taken.contains { $0.overlaps(wanted) } ? findSpot(taken, size, from: (0, row.top)) : (wanted.x, wanted.y)
      let box = HomeBox(x: spot.x, y: spot.y, w: size.w, h: size.h)

      row =
        spot.y == row.top
        ? (spot.x + size.w, row.top, max(row.bottom, spot.y + size.h)) : (spot.x + size.w, spot.y, spot.y + size.h)
      taken.append(box)

      return card.placed(box)
    }
  }

  static func readingOrder(_ cards: [HomeCard]) -> [HomeCard] {
    cards.enumerated().sorted {
      let a = $0.element.box ?? HomeBox(x: 0, y: 0, w: 1, h: 1)
      let b = $1.element.box ?? HomeBox(x: 0, y: 0, w: 1, h: 1)

      return (a.y, a.x, $0.offset) < (b.y, b.x, $1.offset)
    }
    .map(\.element)
  }

  /// Home's cards as a phone stacks them: one column, in reading order, each with its box.
  public static func phoneOrder(_ cards: [HomeCard]) -> [HomeCard] { readingOrder(place(cards)) }

  /// Moves a card to `index` in reading order and repacks the grid so the wide layout reads the same way.
  public static func move(_ cards: [HomeCard], id: String, to index: Int) -> [HomeCard] {
    let order = phoneOrder(cards)

    guard let from = order.firstIndex(where: { $0.id == id }) else { return order }

    let to = min(max(index, 0), order.count - 1)
    var moved = order
    let moving = moved.remove(at: from)

    moved.insert(moving, at: to)

    var placed: [HomeCard] = []
    var cursor = (x: 0, y: 0)

    for card in moved {
      guard let box = card.box else { continue }

      let after = box.y > cursor.y || (box.y == cursor.y && box.x >= cursor.x)
      let own = (card.id != id || from == to) && after && !placed.contains { $0.box?.overlaps(box) == true }
      let spot = own ? (box.x, box.y) : findSpot(placed.compactMap(\.box), Size(w: box.w, h: box.h), from: cursor)

      placed.append(card.placed(HomeBox(x: spot.0, y: spot.1, w: box.w, h: box.h)))
      cursor = (spot.0 + 1, spot.1)
    }

    return readingOrder(placed)
  }

  public static func remove(_ cards: [HomeCard], id: String) -> [HomeCard] {
    phoneOrder(cards).filter { $0.id != id }
  }

  // An id no card has yet, from its kind: `server`, then `server-2`.
  static func freshID(_ cards: [HomeCard], _ kind: HomeCard.Kind) -> String {
    let taken = Set(cards.map(\.id))

    if !taken.contains(kind.rawValue) { return kind.rawValue }

    var number = 2

    while taken.contains("\(kind.rawValue)-\(number)") { number += 1 }

    return "\(kind.rawValue)-\(number)"
  }

  /// A new card at its medium size in the first free spot, or nil when Home is full.
  public static func add(_ cards: [HomeCard], kind: HomeCard.Kind, system: String? = nil) -> [HomeCard]? {
    guard cards.count < most else { return nil }

    let placed = phoneOrder(cards)
    let size = presets(kind)[.medium] ?? Size(w: 4, h: 6)
    let spot = findSpot(placed.compactMap(\.box), size)
    var card = HomeCard(id: freshID(cards, kind), kind: kind)

    card.system = system

    return readingOrder(placed + [card.placed(HomeBox(x: spot.x, y: spot.y, w: size.w, h: size.h))])
  }

  /// A card turned back on: in its old box when that's free, else the first free spot after it.
  public static func restore(_ cards: [HomeCard], _ card: HomeCard) -> [HomeCard]? {
    guard cards.count < most, !cards.contains(where: { $0.id == card.id }), let box = card.box else { return nil }

    let placed = phoneOrder(cards)
    let spot = findSpot(placed.compactMap(\.box), Size(w: box.w, h: box.h), from: (box.x, box.y))

    return readingOrder(placed + [card.placed(HomeBox(x: spot.x, y: spot.y, w: box.w, h: box.h))])
  }

  /// What a weather card shows; one at a preset size takes the same size of the new one.
  public static func show(_ cards: [HomeCard], id: String, _ shows: HomeCard.Shows) -> [HomeCard] {
    let placed = phoneOrder(cards)

    guard let card = placed.first(where: { $0.id == id }), let box = card.box else { return placed }

    let preset = presets(card.kind, shows: card.shows).first { $0.value.w == box.w && $0.value.h == box.h }?.key
    var next = card

    next.shows = shows

    let size = preset.flatMap { presets(next.kind, shows: shows)[$0] } ?? Size(w: box.w, h: box.h)

    return settle(placed, next.placed(clamp(HomeBox(x: box.x, y: box.y, w: size.w, h: size.h))))
  }

  /// Which Beszel system a server card shows; nil is the first Beszel lists.
  public static func showSystem(_ cards: [HomeCard], id: String, _ system: String?) -> [HomeCard] {
    phoneOrder(cards).map { card in
      guard card.id == id else { return card }

      var next = card

      next.system = system

      return next
    }
  }

  // `fixed` keeps its box; each other card keeps its own when it's free, else moves straight down.
  static func settle(_ cards: [HomeCard], _ fixed: HomeCard) -> [HomeCard] {
    var kept = [fixed]

    for card in readingOrder(cards) where card.id != fixed.id {
      guard let box = card.box else { continue }

      let taken = kept.compactMap(\.box)
      var y = box.y
      var spot: (x: Int, y: Int)?

      while y + box.h <= rows {
        if !taken.contains(where: { $0.overlaps(HomeBox(x: box.x, y: y, w: box.w, h: box.h)) }) {
          spot = (box.x, y)

          break
        }

        y += 1
      }

      let at = spot ?? findSpot(taken, Size(w: box.w, h: box.h))

      kept.append(card.placed(HomeBox(x: at.x, y: at.y, w: box.w, h: box.h)))
    }

    return readingOrder(kept)
  }
}
