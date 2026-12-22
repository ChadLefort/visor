import CoreGraphics

final class TranscriptRowFrames {
  private struct Key: Hashable {
    let id: String
    let width: Int
  }

  let spacing: CGFloat
  private let top: CGFloat
  private let side: CGFloat
  private let widest: @MainActor (CGFloat) -> CGFloat
  private let bottom: CGFloat
  private let keepsWidths: Bool
  private var heights: [Key: CGFloat] = [:]
  private var estimates: [Key: CGFloat] = [:]
  private var keptWidths: [Int] = []
  private var measured: (total: CGFloat, count: Int) = (0, 0)
  private var width = 0
  private(set) var frames: [CGRect] = []
  private(set) var height: CGFloat = 0

  init(
    top: CGFloat, side: CGFloat, bottom: CGFloat, keepsWidths: Bool, spacing: CGFloat = 18,
    widest: @escaping @MainActor (CGFloat) -> CGFloat = { $0 }
  ) {
    self.spacing = spacing
    self.top = top
    self.side = side
    self.widest = widest
    self.bottom = bottom
    self.keepsWidths = keepsWidths
  }

  private var estimate: CGFloat { measured.count == 0 ? 96 : measured.total / CGFloat(measured.count) }

  func rowWidth(across: CGFloat) -> CGFloat {
    let room = max(0, across - side * 2)

    return min(room, widest(room))
  }

  private func key(_ id: String?, across: CGFloat) -> Key? {
    id.map { Key(id: $0, width: Int(rowWidth(across: across).rounded())) }
  }

  func frame(_ index: Int) -> CGRect? { frames.indices.contains(index) ? frames[index] : nil }

  func forget(_ ids: Set<String>) {
    guard !ids.isEmpty else { return }

    heights = heights.filter { !ids.contains($0.key.id) }
  }

  func place(count: Int, across: CGFloat, id: (Int) -> String?) {
    let width = rowWidth(across: across)
    let x = (across - width) / 2
    var y = top
    var drawn = false

    let roundedWidth = Int(width.rounded())

    if !keepsWidths {
      rewrap(to: roundedWidth)
    } else if roundedWidth != self.width {
      rememberWidth(roundedWidth)
    }

    frames.removeAll(keepingCapacity: true)

    for index in 0..<count {
      let height = key(id(index), across: across).map(height) ?? estimate

      if height > 0 && drawn { y += spacing }

      frames.append(CGRect(x: x, y: y, width: width, height: height))

      if height > 0 {
        y += height
        drawn = true
      }
    }

    self.height = count == 0 ? 0 : y + bottom
  }

  private func rewrap(to next: Int) {
    guard next != width else { return }

    var carried: [Key: CGFloat] = [:]

    for (key, height) in estimates where key.width == width { carried[Key(id: key.id, width: next)] = height }

    for (key, height) in heights where key.width == width { carried[Key(id: key.id, width: next)] = height }

    estimates = carried
    heights = [:]
    width = next
  }

  private func rememberWidth(_ next: Int) {
    let previous = width

    width = next

    if let existing = keptWidths.firstIndex(of: next) { keptWidths.remove(at: existing) }

    keptWidths.append(next)

    if previous > 0 {
      for (key, height) in heights where key.width == previous {
        let target = Key(id: key.id, width: next)

        if heights[target] == nil && estimates[target] == nil { estimates[target] = height }
      }
    }

    while keptWidths.count > 4 {
      let dropped = keptWidths.removeFirst()

      heights = heights.filter { $0.key.width != dropped }
      estimates = estimates.filter { $0.key.width != dropped }
    }
  }

  #if os(macOS)
    func hasHeight(_ id: String?, across: CGFloat) -> Bool {
      key(id, across: across).map { heights[$0] != nil } ?? false
    }

    func updateHeight(
      at index: Int, id: String?, across: CGFloat, to newHeight: CGFloat
    ) -> (
      old: CGFloat, needsPlace: Bool
    )? {
      guard let old = measure(index, id: id, across: across, as: newHeight), frames.indices.contains(index) else {
        return nil
      }

      guard old > 0 && newHeight > 0 else { return (old, true) }

      let delta = newHeight - old

      frames[index].size.height = newHeight

      for next in (index + 1)..<frames.count { frames[next].origin.y += delta }

      height += delta

      return (old, false)
    }
  #endif

  // oxlint-disable-next-line visor/comments -- running-average estimates made the screen jump as rows came on
  // A row keeps the estimate it was first given until it is measured: estimates that followed the running average
  // moved every unmeasured row above the screen, and so the screen, each time a row came on.
  private func height(_ key: Key) -> CGFloat {
    if let height = heights[key] ?? estimates[key] { return height }

    let height = estimate

    estimates[key] = height

    return height
  }

  func measure(_ index: Int, id: String?, across: CGFloat, as height: CGFloat) -> CGFloat? {
    guard let key = key(id, across: across), let frame = frame(index) else { return nil }

    let old = heights[key] ?? frame.height

    if heights[key] == nil {
      measured.total += height
      measured.count += 1
    }

    heights[key] = height

    return abs(height - old) > 0.25 ? old : nil
  }

  func growth(from old: CGFloat, to new: CGFloat) -> CGFloat {
    let gap: CGFloat = (old > 0) == (new > 0) ? 0 : new > 0 ? spacing : -spacing

    return new - old + gap
  }

  func indexes(from minY: CGFloat, to maxY: CGFloat) -> Range<Int> {
    var low = 0
    var high = frames.count

    while low < high {
      let middle = (low + high) / 2

      if frames[middle].maxY < minY { low = middle + 1 } else { high = middle }
    }

    var end = low

    while end < frames.count, frames[end].minY <= maxY { end += 1 }

    return low..<end
  }
}
