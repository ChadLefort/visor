import Foundation

public enum FrameGridEditMode: String, Sendable {
  case move
  case resize
}

public struct FrameOffset: Sendable, Equatable {
  public let x: Double
  public let y: Double

  public init(x: Double, y: Double) {
    self.x = x
    self.y = y
  }
}

public struct FrameRoomChip: Sendable, Equatable, Identifiable {
  public let id: String
  public let name: String
  public let icon: String?

  public init(id: String, name: String, icon: String? = nil) {
    self.id = id
    self.name = name
    self.icon = icon
  }
}

public enum FrameEditor {
  public static let idleScreen = "idle"
  public static let nightScreen = "night"

  public static func entityDomain(_ entity: String) -> String {
    guard let dot = entity.firstIndex(of: ".") else { return "" }

    return String(entity[..<dot])
  }

  public static func firstRow(idle: Bool) -> Int { idle ? 0 : 1 }

  public static func overlaps(_ a: FrameCard, _ b: FrameCard) -> Bool {
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  }

  public static func overlapping(_ cards: [FrameCard]) -> Set<String> {
    Set(
      cards.compactMap { card in
        cards.contains { $0.id != card.id && overlaps(card, $0) } ? card.id : nil
      })
  }

  public static func clampCard(_ card: FrameCard, top: Int) -> FrameCard {
    let grid = FrameRules.server.grid
    let w = min(max(1, card.w), grid.columns)
    let h = min(max(1, card.h), grid.rows - top)
    let x = min(max(0, card.x), grid.columns - w)
    let y = min(max(top, card.y), grid.rows - h)

    var next = card
    next.x = x
    next.y = y
    next.w = w
    next.h = h
    return next
  }

  public static func stepCard(_ card: FrameCard, dx: Int, dy: Int, mode: FrameGridEditMode) -> FrameCard {
    let grid = FrameRules.server.grid
    var next = card

    switch mode {
    case .move:
      next.x += dx
      next.y += dy
    case .resize:
      next.w = min(max(1, card.w + dx), grid.columns - card.x)
      next.h = min(max(1, card.h + dy), grid.rows - card.y)
    }

    return next
  }

  public static func findSpot(
    _ taken: [FrameCard], size: FrameCardSize, top: Int, columns: Int? = nil, rows: Int? = nil
  ) -> (x: Int, y: Int)? {
    let cols = columns ?? FrameRules.server.grid.columns
    let maxRows = rows ?? FrameRules.server.grid.rows

    guard size.w <= cols, top + size.h <= maxRows else { return nil }

    for y in top...(maxRows - size.h) {
      for x in 0...(cols - size.w) {
        let candidate = FrameCard(id: "", kind: "clock", x: x, y: y, w: size.w, h: size.h)

        if !taken.contains(where: { overlaps($0, candidate) }) { return (x, y) }
      }
    }

    return nil
  }

  public static func defaultCardSize(kind: String, entity: String? = nil) -> FrameCardSize {
    let sizes = FrameRules.server.defaultSizes

    if kind == "entity" {
      return sizes.entities[entityDomain(entity ?? "")] ?? sizes.fallbackEntity
    }

    return sizes.kinds[kind] ?? sizes.fallbackEntity
  }

  public static func cardPresets(kind: String, entity: String? = nil) -> [FrameCardPreset] {
    let presets = FrameRules.server.presets

    if kind == "entity" {
      return presets.entities[entityDomain(entity ?? "")] ?? presets.fallbackEntity
    }

    return presets.kinds[kind] ?? presets.fallbackEntity
  }

  public static func centerOffset(_ cards: [FrameCard], top: Int) -> FrameOffset {
    guard !cards.isEmpty else { return FrameOffset(x: 0, y: 0) }

    let grid = FrameRules.server.grid
    let left = cards.map(\.x).min() ?? 0
    let right = cards.map { $0.x + $0.w }.max() ?? 0
    let upper = cards.map(\.y).min() ?? top
    let lower = cards.map { $0.y + $0.h }.max() ?? top

    return FrameOffset(
      x: Double(grid.columns - right - left) / 2,
      y: Double(grid.rows + top - lower - upper) / 2
    )
  }

  public static func packCards(_ cards: [FrameCard]) -> [[FrameCard]] {
    let grid = FrameRules.server.grid
    let columns = grid.columns
    let rows = grid.rows - 1
    let top = grid.rows - rows
    var pages: [[FrameCard]] = [[]]

    for card in cards {
      let size = FrameCardSize(w: min(card.w, columns), h: min(card.h, rows))
      let lastIndex = pages.count - 1

      if let spot = findSpot(pages[lastIndex], size: size, top: top, columns: columns, rows: top + rows) {
        var placed = card
        placed.x = spot.x
        placed.y = spot.y
        placed.w = size.w
        placed.h = size.h
        pages[lastIndex].append(placed)
      } else {
        var placed = card
        placed.x = 0
        placed.y = top
        placed.w = size.w
        placed.h = size.h
        pages.append([placed])
      }
    }

    return pages
  }

  public static func tabCards(_ tab: FrameScreen) -> [FrameCard] {
    tab.pages.flatMap { page in
      page.cards.sorted { a, b in a.y != b.y ? a.y < b.y : a.x < b.x }
    }
  }

  public static func screenCards(_ layout: FrameLayout, screen: String, page: Int = 0) -> [FrameCard] {
    if screen == idleScreen { return layout.idle }

    guard let tab = layout.tabs.first(where: { $0.id == screen }),
      tab.pages.indices.contains(page)
    else { return [] }

    return tab.pages[page].cards
  }

  public static func withCards(
    _ layout: FrameLayout, screen: String, cards: [FrameCard], page: Int = 0
  ) -> FrameLayout {
    var next = layout

    if screen == idleScreen {
      next.idle = cards
      return next
    }

    for index in next.tabs.indices where next.tabs[index].id == screen {
      if next.tabs[index].pages.indices.contains(page) {
        next.tabs[index].pages[page].cards = cards
      }
    }

    return next
  }

  public static func changeCard(
    _ layout: FrameLayout, screen: String, card: FrameCard, page: Int = 0
  ) -> FrameLayout {
    let updated = screenCards(layout, screen: screen, page: page).map { $0.id == card.id ? card : $0 }

    return withCards(layout, screen: screen, cards: updated, page: page)
  }

  public static func addPage(_ layout: FrameLayout, screen: String) -> FrameLayout {
    var next = layout

    for index in next.tabs.indices where next.tabs[index].id == screen {
      if next.tabs[index].pages.count < FrameRules.server.limits.pages {
        next.tabs[index].pages.append(FramePage())
      }
    }

    return next
  }

  public static func removePage(_ layout: FrameLayout, screen: String, page: Int) -> FrameLayout {
    var next = layout

    for index in next.tabs.indices where next.tabs[index].id == screen {
      if next.tabs[index].pages.count > 1, next.tabs[index].pages.indices.contains(page) {
        next.tabs[index].pages.remove(at: page)
      }
    }

    return next
  }

  public static func orderPages(_ layout: FrameLayout, screen: String, order: [Int]) -> FrameLayout {
    var next = layout

    for index in next.tabs.indices where next.tabs[index].id == screen {
      let current = next.tabs[index].pages
      next.tabs[index].pages = order.compactMap { current.indices.contains($0) ? current[$0] : nil }
    }

    return next
  }

  public static func moveToPage(
    _ layout: FrameLayout, screen: String, card: FrameCard, from: Int, to: Int
  ) -> FrameLayout? {
    let target = screenCards(layout, screen: screen, page: to)

    guard let spot = findSpot(target, size: FrameCardSize(w: card.w, h: card.h), top: firstRow(idle: false))
    else { return nil }

    let remaining = screenCards(layout, screen: screen, page: from).filter { $0.id != card.id }
    let left = withCards(layout, screen: screen, cards: remaining, page: from)
    var moved = card
    moved.x = spot.x
    moved.y = spot.y

    return withCards(left, screen: screen, cards: target + [moved], page: to)
  }

  public static func dragCard(
    _ cards: [FrameCard], card: FrameCard, dx: Double, dy: Double,
    mode: FrameGridEditMode, idle: Bool, center: Bool
  ) -> FrameCard {
    let top = firstRow(idle: idle)

    if !center {
      return clampCard(stepCard(card, dx: Int(dx.rounded()), dy: Int(dy.rounded()), mode: mode), top: top)
    }

    let others = cards.filter { $0.id != card.id }

    func corner(_ placed: FrameCard) -> FrameOffset {
      let offset = centerOffset(others + [placed], top: top)
      let w = mode == .move ? 0 : placed.w
      let h = mode == .move ? 0 : placed.h

      return FrameOffset(x: Double(placed.x + w) + offset.x, y: Double(placed.y + h) + offset.y)
    }

    let from = corner(card)

    func score(_ placed: FrameCard) -> (Double, Int) {
      let at = corner(placed)
      let moved = abs(placed.x - card.x) + abs(placed.y - card.y)
      let grown = abs(placed.w - card.w) + abs(placed.h - card.h)

      return (abs(at.x - from.x - dx) + abs(at.y - from.y - dy), moved + grown)
    }

    return dragOptions(card, mode: mode, top: top).reduce(card) { best, option in
      let a = score(option)
      let b = score(best)

      return a.0 < b.0 || (a.0 == b.0 && a.1 < b.1) ? option : best
    }
  }

  public static func dropCard(
    _ cards: [FrameCard], card: FrameCard, drawnX: Int, drawnY: Int, idle: Bool, center: Bool
  ) -> FrameCard? {
    let top = firstRow(idle: idle)
    let isFree: (FrameCard) -> Bool = { placed in !cards.contains { overlaps($0, placed) } }

    if !center {
      var candidate = card
      candidate.x = drawnX
      candidate.y = drawnY
      let clamped = clampCard(candidate, top: top)

      return isFree(clamped) ? clamped : nil
    }

    func away(_ placed: FrameCard) -> Double {
      let offset = centerOffset(cards + [placed], top: top)

      return abs(Double(placed.x) + offset.x - Double(drawnX))
        + abs(Double(placed.y) + offset.y - Double(drawnY))
    }

    return dragOptions(card, mode: .move, top: top)
      .filter(isFree)
      .reduce(nil) { best, option in
        guard let best else { return option }

        return away(option) < away(best) ? option : best
      }
  }

  public static func addCard(
    _ cards: [FrameCard], kind: String, entity: String? = nil, system: String? = nil, idle: Bool
  ) -> FrameCard? {
    let smallest = cardPresets(kind: kind, entity: entity).first.map { FrameCardSize(w: $0.w, h: $0.h) }
    let candidates: [FrameCardSize] = [
      defaultCardSize(kind: kind, entity: entity),
      smallest,
      FrameCardSize(w: 1, h: 1),
    ].compactMap { $0 }

    for size in candidates {
      if let spot = findSpot(cards, size: size, top: firstRow(idle: idle)) {
        return FrameCard(
          id: freshId(cards, base: entity ?? system ?? kind),
          kind: kind, entity: entity, system: system,
          x: spot.x, y: spot.y, w: size.w, h: size.h
        )
      }
    }

    return nil
  }

  public static func addTab(_ layout: FrameLayout) -> FrameLayout {
    guard layout.tabs.count < FrameRules.server.limits.tabs else { return layout }

    var next = layout
    var number = 1

    while layout.tabs.contains(where: { $0.id == "tab-\(number)" }) { number += 1 }

    next.tabs.append(FrameScreen(id: "tab-\(number)", title: "New tab"))
    return next
  }

  public static func removeTab(_ layout: FrameLayout, id: String) -> FrameLayout {
    guard layout.tabs.count > 1 else { return layout }

    var next = layout
    next.tabs.removeAll { $0.id == id }
    return next
  }

  public static func moveTabs(
    _ layout: FrameLayout, moved: Set<String>, target: String, after: Bool
  ) -> FrameLayout {
    let kept = layout.tabs.filter { !moved.contains($0.id) }
    let moving = layout.tabs.filter { moved.contains($0.id) }

    guard let at = kept.firstIndex(where: { $0.id == target }) else { return layout }

    let index = after ? at + 1 : at
    var next = layout
    next.tabs = Array(kept[..<index]) + moving + Array(kept[index...])
    return next
  }

  public static func hasRoom(_ card: FrameCard) -> Bool {
    card.kind == "entity" || card.kind == "camera"
  }

  public static func tabAreas(
    _ cards: [FrameCard], catalog: FrameEntityCatalog?, icons: [String: String]? = nil
  ) -> [FrameRoomChip] {
    let rooms = Set(
      cards.compactMap { card -> String? in
        guard hasRoom(card) else { return nil }

        return catalog?.entities.first { $0.id == card.entity }?.area
      })

    return (catalog?.areas ?? [])
      .filter { rooms.contains($0.id) }
      .map { area in
        FrameRoomChip(id: area.id, name: area.name, icon: icons?[area.id] ?? area.icon)
      }
  }

  public static func cardName(
    _ card: FrameCard, catalog: FrameEntityCatalog?, systems: [FrameServerSystem] = []
  ) -> String {
    let labels = FrameRules.server.cardLabels

    if card.kind == "server" {
      return systems.first { $0.id == card.system }?.name ?? labels["server"] ?? "Server"
    }

    guard let entityId = card.entity else { return labels[card.kind] ?? card.kind }

    let option = catalog?.entities.first { $0.id == entityId }

    return option?.shortName ?? option?.name ?? entityId
  }

  public static func nextSystem(_ systems: [FrameServerSystem], placed: [FrameCard]) -> String? {
    (systems.first { system in !placed.contains { $0.system == system.id } } ?? systems.first)?.id
  }

  public static func iconLabel(_ name: String) -> String {
    FrameRules.server.icon(named: name)?.label ?? name
  }

  public static func findIcons(_ query: String) -> [FrameIconSpec] {
    let icons = FrameRules.server.icons
    let words = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

    guard !words.isEmpty else { return icons }

    var buckets: [[FrameIconSpec]] = [[], [], []]

    for icon in icons {
      let terms =
        [icon.name.replacingOccurrences(of: "-", with: " ")]
        + icon.label.lowercased().components(separatedBy: ", ")

      if terms.contains(where: { $0.hasPrefix(words) }) {
        buckets[0].append(icon)
      } else if terms.contains(where: { $0.split(separator: " ").contains { $0.hasPrefix(words) } }) {
        buckets[1].append(icon)
      } else if terms.contains(where: { $0.contains(words) }) {
        buckets[2].append(icon)
      }
    }

    return buckets.flatMap { $0 }
  }

  public static func validLightSteps(_ steps: [Int]) -> Bool {
    guard steps.count == FrameRules.server.lightSteps.count else { return false }

    for (index, step) in steps.enumerated() {
      if step < 1 || step > 100 { return false }
      if index > 0 && step <= steps[index - 1] { return false }
    }

    return true
  }

  private static func dragOptions(_ card: FrameCard, mode: FrameGridEditMode, top: Int) -> [FrameCard] {
    let grid = FrameRules.server.grid
    var options: [FrameCard] = []

    if mode == .move {
      guard top <= grid.rows - card.h, card.w <= grid.columns else { return [card] }

      for y in top...(grid.rows - card.h) {
        for x in 0...(grid.columns - card.w) {
          var placed = card
          placed.x = x
          placed.y = y
          options.append(placed)
        }
      }
    } else {
      guard card.y < grid.rows, card.x < grid.columns else { return [card] }

      for h in 1...(grid.rows - card.y) {
        for w in 1...(grid.columns - card.x) {
          var placed = card
          placed.w = w
          placed.h = h
          options.append(placed)
        }
      }
    }

    return options
  }

  private static func freshId(_ cards: [FrameCard], base: String) -> String {
    let taken = Set(cards.map(\.id))
    let stem = String(base.prefix(56))

    if !taken.contains(stem) { return stem }

    var number = 2

    while taken.contains("\(stem)-\(number)") { number += 1 }

    return "\(stem)-\(number)"
  }
}
