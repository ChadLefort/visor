import AppKit
import CoreGraphics
import Foundation
import VisorKit

struct HistorySnapshotKey: Hashable {
  enum Kind: Hashable {
    case spot(History.Spot)
    case pageSub(History.Spot, Int)
  }

  let pane: PaneID
  let kind: Kind
}

nonisolated struct HistorySnapshot {
  let image: CGImage
  let windowRect: CGRect
  let scale: CGFloat
  let isDark: Bool

  var byteCost: Int { image.bytesPerRow * image.height }
}

final class HistorySnapshotCache {
  static let shared = HistorySnapshotCache()

  private let maxEntries: Int
  private let maxBytes: Int
  private var entries: [HistorySnapshotKey: HistorySnapshot] = [:]
  private var order: [HistorySnapshotKey] = []
  private var totalBytes = 0
  private(set) var clearings = 0
  private var pressureSource: DispatchSourceMemoryPressure?

  init(maxEntries: Int = 8, maxBytes: Int = 240 * 1024 * 1024, observeMemoryPressure: Bool = true) {
    self.maxEntries = maxEntries
    self.maxBytes = maxBytes

    if observeMemoryPressure {
      let source = DispatchSource.makeMemoryPressureSource(eventMask: [.warning, .critical], queue: .main)

      source.setEventHandler { [weak self] in
        MainActor.assumeIsolated { self?.clear() }
      }
      source.resume()
      pressureSource = source
    }
  }

  isolated deinit { pressureSource?.cancel() }

  func store(_ snapshot: HistorySnapshot, for key: HistorySnapshotKey) {
    remove(key)

    guard snapshot.byteCost <= maxBytes else { return }

    entries[key] = snapshot
    order.append(key)
    totalBytes += snapshot.byteCost
    evictIfNeeded()
  }

  func snapshot(for key: HistorySnapshotKey, isDark: Bool) -> HistorySnapshot? {
    guard let entry = entries[key] else { return nil }

    guard entry.isDark == isDark else {
      remove(key)

      return nil
    }

    if let index = order.firstIndex(of: key) {
      order.remove(at: index)
      order.append(key)
    }

    return entry
  }

  func remove(_ key: HistorySnapshotKey) {
    guard let removed = entries.removeValue(forKey: key) else { return }

    totalBytes = max(0, totalBytes - removed.byteCost)

    if let index = order.firstIndex(of: key) { order.remove(at: index) }
  }

  func removeAll(for pane: PaneID) {
    let keys = order.filter { $0.pane == pane }

    for key in keys { remove(key) }
  }

  func clear() {
    clearings += 1
    entries.removeAll()
    order.removeAll()
    totalBytes = 0
  }

  private func evictIfNeeded() {
    while entries.count > maxEntries || totalBytes > maxBytes, let oldest = order.first {
      remove(oldest)
    }
  }
}
