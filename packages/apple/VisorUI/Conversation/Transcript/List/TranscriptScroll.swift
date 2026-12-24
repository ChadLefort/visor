import SwiftUI

@Observable
final class TranscriptScroll {
  static let typingRow = "partial-reply"

  var atLatest = true {
    didSet {
      #if os(macOS)
        untrackedAtLatest = atLatest

        if oldValue != atLatest { onReadingChange?() }
      #endif
    }
  }
  var userScrolling = false
  var typingVisible = true
  #if os(macOS)
    @ObservationIgnored private(set) var untrackedAtLatest = true
    @ObservationIgnored var readingMark: String? {
      didSet { if oldValue != readingMark { onReadingChange?() } }
    }
    @ObservationIgnored var onReadingChange: (() -> Void)?
    @ObservationIgnored weak var readingObserver: AnyObject?
  #endif
  @ObservationIgnored weak var owner: (any TranscriptScrolling)?

  func toLatest() { owner?.toLatest() }
}

protocol TranscriptScrolling: AnyObject {
  func toLatest()
}

struct RowChange: Equatable {
  let id: String
  let apply: (() -> Void) -> Void

  func callAsFunction(_ body: () -> Void) { apply(body) }

  static func == (lhs: Self, rhs: Self) -> Bool { lhs.id == rhs.id }
}

extension EnvironmentValues {
  @Entry var rowChange: RowChange?
}

final class TranscriptEntries<Entry: Identifiable & Equatable> where Entry.ID == String {
  private(set) var entries: [String: Entry] = [:]

  func take(_ next: [Entry]) -> (ids: [String], changed: Set<String>) {
    var ids: [String] = []
    var byId: [String: Entry] = [:]
    var changed = Set<String>()

    ids.reserveCapacity(next.count)

    for entry in next where byId[entry.id] == nil {
      byId[entry.id] = entry
      ids.append(entry.id)

      if let old = entries[entry.id], old != entry { changed.insert(entry.id) }
    }

    entries = byId

    return (ids, changed)
  }
}
