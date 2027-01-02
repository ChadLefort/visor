import AppKit
import SwiftUI
import VisorKit

struct TranscriptList<Entry: Identifiable & Equatable, Cell: View>: NSViewRepresentable
where Entry.ID == String {
  let entries: [Entry]
  let scroll: TranscriptScroll
  let heights: TranscriptRowHeights
  let placed: () -> Void
  let insets: EdgeInsets
  let seen: Bool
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
  @Environment(\.transcriptDeck) private var deck

  func makeNSView(context: Context) -> TranscriptSlot { TranscriptSlot() }

  static func dismantleNSView(_ slot: TranscriptSlot, coordinator: ()) {
    slot.deck?.leave(slot)
  }

  func updateNSView(_ slot: TranscriptSlot, context: Context) {
    guard let deck else {
      assertionFailure("A transcript list draws on the stage of the keepsTranscripts() around it")

      return
    }

    let drawers = drawers
    let transcript = deck.show(scroll, in: slot, seen: seen) { seen in
      let parts = Parts(seen: seen)
      let controller = TranscriptController(scroll: scroll, heights: heights, pool: parts.pool) {
        drawers.slideHeldUntil
      }

      return (controller, parts)
    }

    guard let (controller, parts) = transcript else { return }

    let shown = parts.take(entries, reuseKind: reuseKind)

    slot.deck = deck

    parts.pool.render = { [weak parts] id in parts?.entries[id].map(cell) }
    controller.tapped = tapped
    controller.rowsPlaced = placed
    controller.loadEarlier = loadEarlier
    controller.prewarm = prewarm
    controller.hasEarlier = hasEarlier
    controller.loadingEarlier = loadingEarlier
    controller.inset(top: insets.top, bottom: insets.bottom, slides: context.transaction.raisesComposer)
    controller.widen(to: ReadingColumn.widening(focusing: keyboard.focusing))
    controller.show(shown.ids, changed: shown.changed, kinds: shown.kinds, outlineMarks: outlineMarkIDs)
  }

  // oxlint-disable-next-line visor/comments -- without an answer AppKit adds up the constraints of everything inside to find the size
  func sizeThatFits(_ proposal: ProposedViewSize, nsView: TranscriptSlot, context: Context) -> CGSize? {
    proposal.replacingUnspecifiedDimensions(by: .zero)
  }

  final class Parts {
    let pool: TranscriptCellPool<Cell>
    private let tracker: TranscriptEntries<Entry>
    private var lastEntries: [Entry] = []
    private var lastIDs: [String] = []
    private var lastKinds: [String: String] = [:]

    init(seen: WindowVisibility) {
      pool = TranscriptCellPool(seen: seen) { _ in nil }
      tracker = TranscriptEntries()
    }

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

      for (id, entry) in tracker.entries {
        kinds[id] = result.changed.contains(id) ? reuseKind(entry) : lastKinds[id] ?? reuseKind(entry)
      }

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
