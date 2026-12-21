import SwiftUI

// oxlint-disable-next-line visor/comments -- AppKit animates List .onMove
/// Lists use `.onMove` instead, which AppKit animates.
@MainActor @Observable
final class Reorder {
  private(set) var live: [String]?
  private(set) var held: String?
  private(set) var lifted: String?
  private(set) var origin = CGPoint.zero
  @ObservationIgnored fileprivate var frames: [String: CGRect] = [:]
  fileprivate let space = UUID()
  @ObservationIgnored private var start = CGRect.zero
  @ObservationIgnored private var passed: String?
  @ObservationIgnored private var released = false

  func arranged<Item>(_ items: [Item], id: (Item) -> String) -> [Item] {
    guard let live else { return items }

    let rank = Dictionary(live.enumerated().map { ($1, $0) }, uniquingKeysWith: { first, _ in first })

    return items.enumerated()
      .sorted { (rank[id($0.element)] ?? live.count + $0.offset) < (rank[id($1.element)] ?? live.count + $1.offset) }
      .map(\.element)
  }

  func release() {
    guard let id = held else { return }

    released = true
    passed = nil

    withAnimation(Motion.settle) {
      held = nil
      live = nil
    } completion: {
      if self.held == nil, self.lifted == id { self.lifted = nil }
    }
  }

  fileprivate func drag(_ id: String, _ value: DragGesture.Value, in area: ReorderArea) {
    guard !released else { return }

    if held == nil {
      start = frames[id] ?? .zero
      origin = start.origin
      live = live ?? area.order
      withAnimation(Motion.lift) {
        held = id
        lifted = id
      }
    }

    guard held == id, var next = live, let from = next.firstIndex(of: id) else { return }

    origin = CGPoint(
      x: start.minX + (area.axis == .vertical ? 0 : value.translation.width),
      y: start.minY + (area.axis == .horizontal ? 0 : value.translation.height))

    guard let to = area.slot.map({ $0(value.location, id) }) ?? coveredSlot(held: id, in: next),
      next.indices.contains(to), to != from
    else { return }

    next.move(fromOffsets: [from], toOffset: to > from ? to + 1 : to)
    Haptics.alignment()
    withAnimation(Motion.slide) { live = next }
  }

  private func coveredSlot(held id: String, in order: [String]) -> Int? {
    let drawn = CGRect(origin: origin, size: start.size)

    if let passed, !covers(passed, drawn) { self.passed = nil }

    let over = order.filter { $0 != id && $0 != passed && covers($0, drawn) }
      .min { distance(from: drawn, to: $0) < distance(from: drawn, to: $1) }

    guard let over else { return nil }

    passed = over

    return order.firstIndex(of: over)
  }

  private func covers(_ item: String, _ drawn: CGRect) -> Bool {
    frames[item].map { drawn.contains(CGPoint(x: $0.midX, y: $0.midY)) } ?? false
  }

  private func distance(from drawn: CGRect, to item: String) -> CGFloat {
    guard let frame = frames[item] else { return .infinity }

    return hypot(frame.midX - drawn.midX, frame.midY - drawn.midY)
  }

  fileprivate func drop(_ id: String, in area: ReorderArea) {
    released = false

    guard held == id else { return }

    let dropped = live
    passed = nil

    withAnimation(Motion.settle) {
      held = nil
    } completion: {
      if self.held == nil, self.lifted == id { self.lifted = nil }
    }

    guard let dropped, dropped != area.order else {
      live = nil
      return
    }

    Task {
      await area.commit(dropped)
      live = nil
    }
  }

  fileprivate func step(_ id: String, by: Int, in area: ReorderArea) {
    var next = live ?? area.order

    guard let from = next.firstIndex(of: id), next.indices.contains(from + by) else { return }

    next.swapAt(from, from + by)
    withAnimation(Motion.slide) { live = next }

    Task {
      await area.commit(next)
      live = nil
    }
  }

  private enum Motion {
    static let lift = Animation.spring(duration: DeskMotion.base, bounce: 0.2)
    static let slide = Animation.spring(duration: DeskMotion.slow, bounce: 0.12)
    static let settle = Animation.spring(duration: DeskMotion.slow, bounce: 0.18)
  }
}

typealias Slot = (_ pointer: CGPoint, _ held: String) -> Int?

private struct ReorderArea {
  let reorder: Reorder
  let order: [String]
  let axis: Axis?
  let slot: Slot?
  let commit: ([String]) async -> Void
}

extension View {
  func reorderArea(
    _ reorder: Reorder, order: [String], axis: Axis? = nil, slot: Slot? = nil,
    commit: @escaping ([String]) async -> Void
  ) -> some View {
    coordinateSpace(.named(reorder.space))
      .environment(
        \.reorderArea, ReorderArea(reorder: reorder, order: order, axis: axis, slot: slot, commit: commit))
  }

  func reorderItem(_ id: String, disabled: Bool = false, shape: AnyShape? = nil) -> some View {
    modifier(ReorderItem(id: id, disabled: disabled, shape: shape))
  }
}

extension EnvironmentValues {
  @Entry fileprivate var reorderArea: ReorderArea?
}

private struct ReorderItem: ViewModifier {
  let id: String
  let disabled: Bool
  let shape: AnyShape?
  @Environment(\.reorderArea) private var area
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @GestureState private var dragging = false

  func body(content: Content) -> some View {
    if let area, !disabled {
      let reorder = area.reorder
      let held = reorder.held == id
      let lifted = reorder.lifted == id
      let space = reorder.space
      let origin = held ? reorder.origin : nil

      content
        .background {
          if let shape {
            shape.fill(Palette.bg)
              .shadow(color: .black.opacity(held ? 0.3 : 0), radius: held ? 18 : 0, y: held ? 8 : 0)
              .opacity(lifted ? 1 : 0)
          }
        }
        .shadow(
          color: .black.opacity(shape == nil && held ? 0.25 : 0), radius: shape == nil && held ? 14 : 0,
          y: shape == nil && held ? 6 : 0
        )
        .onGeometryChange(for: CGRect.self) {
          $0.frame(in: .named(space))
        } action: {
          reorder.frames[id] = $0
        }
        .scaleEffect(held && !reduceMotion ? 1.03 : 1)
        // oxlint-disable-next-line visor/comments -- SwiftUI reports measured frames a layout pass late
        // Offset from the frame it has in this very pass, sliding or not, so the held item stays under the pointer while
        // its slot moves beneath it; a measured frame arrives a pass late and would make it hop.
        .visualEffect { content, proxy in
          let now = proxy.frame(in: .named(space)).origin

          return content.offset(origin.map { CGSize(width: $0.x - now.x, height: $0.y - now.y) } ?? .zero)
        }
        .zIndex(lifted ? 1 : 0)
        .highPriorityGesture(
          DragGesture(minimumDistance: 6, coordinateSpace: .named(space))
            .updating($dragging) { _, state, _ in state = true }
            .onChanged { reorder.drag(id, $0, in: area) }
        )
        .onChange(of: dragging) {
          if !dragging { reorder.drop(id, in: area) }
        }
        .accessibilityAction(named: "Move earlier") { reorder.step(id, by: -1, in: area) }
        .accessibilityAction(named: "Move later") { reorder.step(id, by: 1, in: area) }
    } else {
      content
    }
  }
}
