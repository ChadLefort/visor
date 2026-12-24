import AppKit
import SwiftUI
import VisorKit

struct TranscriptList<Entry: Identifiable & Equatable, Cell: View>: NSViewControllerRepresentable
where Entry.ID == String {
  let entries: [Entry]
  let scroll: TranscriptScroll
  let heights: TranscriptRowHeights
  let insets: EdgeInsets
  let hasEarlier: Bool
  let loadingEarlier: Bool
  let outlineMarkIDs: Set<String>
  let reuseKind: (Entry) -> String
  let loadEarlier: () -> Void
  let prewarm: ([String]) -> Void
  let tapped: () -> Void
  @ViewBuilder let cell: (Entry) -> Cell
  @Environment(DrawerWidths.self) private var drawers
  @Environment(Keyboard.self) private var keyboard

  func makeCoordinator() -> Coordinator { Coordinator() }

  func makeNSViewController(context: Context) -> TranscriptController {
    let coordinator = context.coordinator
    let pool = TranscriptCellPool<Cell> { id in coordinator.entries[id].map(cell) }
    let drawers = drawers

    coordinator.pool = pool

    return TranscriptController(scroll: scroll, heights: heights, pool: pool) { drawers.slideHeldUntil }
  }

  static func dismantleNSViewController(_ controller: TranscriptController, coordinator: Coordinator) {
    controller.cleanup()
  }

  func updateNSViewController(_ controller: TranscriptController, context: Context) {
    let coordinator = context.coordinator
    let shown = coordinator.take(entries, reuseKind: reuseKind)

    coordinator.pool?.render = { id in coordinator.entries[id].map(cell) }
    controller.tapped = tapped
    controller.loadEarlier = loadEarlier
    controller.prewarm = prewarm
    controller.hasEarlier = hasEarlier
    controller.loadingEarlier = loadingEarlier
    controller.inset(top: insets.top, bottom: insets.bottom)
    controller.widen(to: ReadingColumn.widening(focusing: keyboard.focusing))
    controller.show(shown.ids, changed: shown.changed, kinds: shown.kinds, outlineMarks: outlineMarkIDs)
  }

  // oxlint-disable-next-line visor/comments -- AppKit adds up the constraints of every row to find a view's own size
  /// The list takes the space it is given. Without an answer AppKit goes through every row's views for one.
  func sizeThatFits(
    _ proposal: ProposedViewSize, nsViewController: TranscriptController, context: Context
  ) -> CGSize? {
    proposal.replacingUnspecifiedDimensions(by: .zero)
  }

  final class Coordinator {
    private let tracker: TranscriptEntries<Entry>
    private var lastEntries: [Entry] = []
    private var lastIDs: [String] = []
    private var lastKinds: [String: String] = [:]
    var pool: TranscriptCellPool<Cell>?

    init() { tracker = TranscriptEntries() }

    var entries: [String: Entry] { tracker.entries }

    func take(
      _ next: [Entry], reuseKind: (Entry) -> String
    ) -> (ids: [String], changed: Set<String>, kinds: [String: String]) {
      if next.count == lastEntries.count, !next.isEmpty, Self.sameStorage(next, lastEntries) {
        return (lastIDs, [], lastKinds)
      }

      let result = tracker.take(next)
      var kinds: [String: String] = [:]

      kinds.reserveCapacity(result.ids.count)

      for (id, entry) in tracker.entries { kinds[id] = reuseKind(entry) }

      lastEntries = next
      lastIDs = result.ids
      lastKinds = kinds

      return (result.ids, result.changed, kinds)
    }

    private static func sameStorage(_ lhs: [Entry], _ rhs: [Entry]) -> Bool {
      lhs.withUnsafeBufferPointer { left in
        rhs.withUnsafeBufferPointer { right in
          left.baseAddress != nil && left.baseAddress == right.baseAddress
        }
      }
    }
  }
}
