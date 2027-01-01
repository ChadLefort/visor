import Foundation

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

    struct Label: Decodable, Sendable {
      let title: String
      let hint: String
    }

    public var title: String { Contract.shared.homeCards[rawValue]?.title ?? rawValue }
    public var hint: String { Contract.shared.homeCards[rawValue]?.hint ?? "" }
  }

  public enum Shows: String, CaseIterable, Sendable {
    case now, hourly, daily
  }

  public private(set) var fields: [String: JSONValue]

  public var id: String { fields["id"]?.string ?? "" }
  public var kind: Kind { fields["kind"]?.string.flatMap(Kind.init) ?? .needs }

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

  public var system: String? {
    get { fields["system"]?.string }
    set { fields["system"] = newValue.map { .string($0) } }
  }

  public var box: HomeBox? {
    guard let x = fields["x"]?.number, let y = fields["y"]?.number, let w = fields["w"]?.number,
      let h = fields["h"]?.number, [x, y, w, h].allSatisfy(\.isFinite)
    else { return nil }

    return HomeBox(x: Int(x.rounded()), y: Int(y.rounded()), w: Int(w.rounded()), h: Int(h.rounded()))
  }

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

  #if os(iOS)
    public static let defaults = Contract.shared.home.phoneDefaults.compactMap(HomeCard.init)
  #else
    public static let defaults = Contract.shared.home.defaults.compactMap(HomeCard.init)
  #endif

  public static func cards(_ saved: [JSONValue]?) -> [HomeCard] {
    guard let saved else { return defaults }

    var ids = Set<String>()

    return Array(
      saved.compactMap(HomeCard.init).filter { ids.insert($0.id).inserted }.prefix(HomeGrid.most))
  }
}

public enum HomeGrid {
  struct Rules: Decodable, Sendable {
    let columns: Int
    let rows: Int
    let cardRows: Int
    let most: Int
    let kinds: [String]
    let views: [String: String]
    let shows: [String]
    let defaults: [JSONValue]
    let phoneDefaults: [JSONValue]
    let presets: [String: [String: Size]]
    let weather: [String: [String: Size]]
    let usageCorners: [String]
    let usageCorner: String
    let usageCornerLabels: [String: String]
  }

  public static let columns = Contract.shared.home.columns
  public static let cardRows = Contract.shared.home.cardRows
  public static let most = Contract.shared.home.most
  public static let rows = Contract.shared.home.rows

  public enum Preset: String, CaseIterable, Sendable { case small, medium, large }

  public struct Size: Decodable, Sendable, Hashable {
    public let w: Int
    public let h: Int
  }

  public static func presets(_ kind: HomeCard.Kind, shows: HomeCard.Shows = .now) -> [Preset: Size] {
    let home = Contract.shared.home
    let sizes = (kind == .weather ? home.weather[shows.rawValue] : home.presets[kind.rawValue]) ?? [:]

    return Dictionary(uniqueKeysWithValues: sizes.compactMap { key, size in Preset(rawValue: key).map { ($0, size) } })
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

  static func findSpot(_ taken: [HomeBox], _ size: Size, from: (x: Int, y: Int) = (0, 0)) -> (x: Int, y: Int) {
    let fits = Size(w: min(max(size.w, 1), columns), h: min(max(size.h, 1), cardRows))

    return scan(taken, fits, from: from) ?? scan(taken, fits, from: (0, 0)) ?? (0, rows - fits.h)
  }

  static func place(_ cards: [HomeCard]) -> [HomeCard] {
    let boxes = cards.map { $0.box.map(clamp) }
    var taken = boxes.compactMap { $0 }
    var row = (x: 0, top: 0, bottom: 0)

    return zip(cards, boxes).map { card, boxed in
      if let boxed { return card.placed(boxed) }

      let size = Size(w: columns / 3, h: medium(card).h)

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

  public static func phoneOrder(_ cards: [HomeCard]) -> [HomeCard] { readingOrder(place(cards)) }

  private static func hides(_ card: HomeCard, off: [String]) -> Bool {
    Contract.shared.home.views[card.kind.rawValue].map(off.contains) ?? false
  }

  public static func placed(_ cards: [HomeCard], off: [String]) -> [HomeCard] {
    readingOrder(place(place(cards.filter { !hides($0, off: off) }) + cards.filter { hides($0, off: off) }))
  }

  // oxlint-disable-next-line visor/comments -- mirrors the shared `shownHomeCards`
  public static func shown(_ cards: [HomeCard], off: [String]) -> [HomeCard] {
    closing(
      place(cards.filter { !hides($0, off: off) }),
      left: cards.filter { hides($0, off: off) }.compactMap { $0.box.map(clamp) })
  }

  public static func folded(_ cards: [HomeCard], quiet: Set<String>) -> [HomeCard] {
    let folded = cards.map { card in
      guard quiet.contains(card.id), let box = card.box else { return card }

      return card.placed(HomeBox(x: box.x, y: box.y, w: box.w, h: 1))
    }

    return closing(folded, left: cards.compactMap(\.box))
  }

  private static func closing(_ cards: [HomeCard], left: [HomeBox]) -> [HomeCard] {
    let rows = { (boxes: [HomeBox]) in Set(boxes.flatMap { $0.y..<$0.y + $0.h }) }
    let empty = rows(left).subtracting(rows(cards.compactMap(\.box)))

    return readingOrder(
      cards.map { card in
        guard var box = card.box else { return card }

        box.y -= empty.count { $0 < box.y }

        return card.placed(box)
      })
  }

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

  static func freshID(_ cards: [HomeCard], _ kind: HomeCard.Kind) -> String {
    let taken = Set(cards.map(\.id))

    if !taken.contains(kind.rawValue) { return kind.rawValue }

    var number = 2

    while taken.contains("\(kind.rawValue)-\(number)") { number += 1 }

    return "\(kind.rawValue)-\(number)"
  }

  public static func add(_ cards: [HomeCard], kind: HomeCard.Kind, system: String? = nil) -> [HomeCard]? {
    guard cards.count < most else { return nil }

    let placed = phoneOrder(cards)
    let size = presets(kind)[.medium] ?? Size(w: 4, h: 6)
    let spot = findSpot(placed.compactMap(\.box), size)
    var card = HomeCard(id: freshID(cards, kind), kind: kind)

    card.system = system

    return readingOrder(placed + [card.placed(HomeBox(x: spot.x, y: spot.y, w: size.w, h: size.h))])
  }

  public static func restore(_ cards: [HomeCard], _ card: HomeCard) -> [HomeCard]? {
    guard cards.count < most, !cards.contains(where: { $0.id == card.id }), let box = card.box else { return nil }

    let placed = phoneOrder(cards)
    let spot = findSpot(placed.compactMap(\.box), Size(w: box.w, h: box.h), from: (box.x, box.y))

    return readingOrder(placed + [card.placed(HomeBox(x: spot.x, y: spot.y, w: box.w, h: box.h))])
  }

  public static func show(_ cards: [HomeCard], id: String, _ shows: HomeCard.Shows) -> [HomeCard] {
    let placed = phoneOrder(cards)

    guard let card = placed.first(where: { $0.id == id }), let box = card.box else { return placed }

    let preset = presets(card.kind, shows: card.shows).first { $0.value.w == box.w && $0.value.h == box.h }?.key
    var next = card

    next.shows = shows

    let size = preset.flatMap { presets(next.kind, shows: shows)[$0] } ?? Size(w: box.w, h: box.h)

    return settle(placed, next.placed(clamp(HomeBox(x: box.x, y: box.y, w: size.w, h: size.h))))
  }

  public static func showSystem(_ cards: [HomeCard], id: String, _ system: String?) -> [HomeCard] {
    phoneOrder(cards).map { card in
      guard card.id == id else { return card }

      var next = card

      next.system = system

      return next
    }
  }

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
