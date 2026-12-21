import AppKit
import SwiftUI
import VisorKit

struct TranscriptList<Entry: Identifiable & Equatable, Cell: View>: NSViewControllerRepresentable
where Entry.ID == String {
  let entries: [Entry]
  let scroll: TranscriptScroll
  let insets: EdgeInsets
  let hasEarlier: Bool
  let loadingEarlier: Bool
  let outlineMarkIDs: Set<String>
  let reuseKind: (Entry) -> String
  let loadEarlier: () -> Void
  let prewarm: ([String]) -> Void
  let tapped: () -> Void
  @ViewBuilder let cell: (Entry) -> Cell

  func makeCoordinator() -> Coordinator { Coordinator() }

  func makeNSViewController(context: Context) -> TranscriptController {
    let coordinator = context.coordinator
    let pool = TranscriptCellPool<Cell> { id in coordinator.entries[id].map(cell) }

    coordinator.pool = pool

    return TranscriptController(scroll: scroll, pool: pool)
  }

  static func dismantleNSViewController(_ controller: TranscriptController, coordinator: Coordinator) {
    controller.cleanup()
  }

  func updateNSViewController(_ controller: TranscriptController, context: Context) {
    let coordinator = context.coordinator
    let shown = coordinator.take(entries)

    coordinator.pool?.render = { id in coordinator.entries[id].map(cell) }
    controller.tapped = tapped
    controller.loadEarlier = loadEarlier
    controller.prewarm = prewarm
    controller.hasEarlier = hasEarlier
    controller.loadingEarlier = loadingEarlier
    controller.inset(top: insets.top, bottom: insets.bottom)
    controller.widen(to: ReadingColumn.widening)

    var kinds: [String: String] = [:]

    kinds.reserveCapacity(shown.ids.count)

    for (id, entry) in coordinator.entries { kinds[id] = reuseKind(entry) }

    controller.show(shown.ids, changed: shown.changed, kinds: kinds, outlineMarks: outlineMarkIDs)
  }

  final class Coordinator {
    private let tracker: TranscriptEntries<Entry>
    var pool: TranscriptCellPool<Cell>?

    init() { tracker = TranscriptEntries() }

    var entries: [String: Entry] { tracker.entries }

    func take(_ next: [Entry]) -> (ids: [String], changed: Set<String>) { tracker.take(next) }
  }
}
