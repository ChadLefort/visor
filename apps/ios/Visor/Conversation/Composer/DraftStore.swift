import Foundation
import VisorKit

#if canImport(UIKit)
  import UIKit
#else
  import AppKit
#endif

struct DraftCache<Value> {
  private(set) var storage: [String: Value]
  private var order: [String]
  private let limit: Int

  init(initial: [String: Value] = [:], limit: Int) {
    storage = initial
    order = Array(initial.keys)
    self.limit = limit
  }

  subscript(key: String) -> Value? { storage[key] }

  @discardableResult
  mutating func set(_ value: Value, for key: String) -> [Value] {
    storage[key] = value
    order.removeAll { $0 == key }
    order.append(key)

    var evicted: [Value] = []

    while order.count > limit {
      if let removed = storage.removeValue(forKey: order.removeFirst()) { evicted.append(removed) }
    }

    return evicted
  }

  @discardableResult
  mutating func remove(_ key: String) -> Value? {
    order.removeAll { $0 == key }

    return storage.removeValue(forKey: key)
  }
}

@MainActor
final class DraftStore {
  static let shared = DraftStore()

  private static let storageKey = "visor.composer.drafts"
  // oxlint-disable-next-line visor/comments -- SwiftUI redraws every reader of a stored setting on any defaults write
  /// Typing writes once it pauses: each write to the defaults redraws every view that reads a stored setting.
  private static let writePause: Duration = .seconds(1)

  // oxlint-disable-next-line visor/comments -- iOS ends a backgrounded app without notice
  // The last moment the app is sure to run: a phone's app is ended in the background without a word, and a Mac's
  // quits.
  #if canImport(UIKit)
    private static let leaving = UIApplication.didEnterBackgroundNotification
  #else
    private static let leaving = NSApplication.willTerminateNotification
  #endif

  private var drafts: DraftCache<String>
  private var chatImages = DraftCache<[ImageAttachment]>(limit: 16)
  private var quotes = DraftCache<String>(limit: 16)
  private var writing: Task<Void, Never>?

  private init() {
    let saved = UserDefaults.standard.dictionary(forKey: Self.storageKey) as? [String: String] ?? [:]

    drafts = DraftCache(initial: saved, limit: 64)
    _ = NotificationCenter.default.addObserver(forName: Self.leaving, object: nil, queue: .main) { [self] _ in
      MainActor.assumeIsolated { writeWaiting() }
    }
  }

  static func chatKey(_ key: String, instance: String?) -> String {
    "chat:\(instance ?? "home"):\(key)"
  }

  func draft(for key: String) -> String {
    drafts[key] ?? ""
  }

  func set(_ text: String, for key: String) {
    if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
      guard drafts.remove(key) != nil else { return }

      persist()

      return
    }

    guard drafts[key] != text else { return }

    drafts.set(text, for: key)
    persistSoon()
  }

  func images(for key: String) -> [ImageAttachment] {
    chatImages[key] ?? []
  }

  func setImages(_ images: [ImageAttachment], for key: String) {
    if images.isEmpty {
      chatImages.remove(key)
    } else {
      chatImages.set(images, for: key)
    }
  }

  func quote(for key: String) -> String? {
    quotes[key]
  }

  func setQuote(_ quote: String?, for key: String) {
    if let quote {
      quotes.set(quote, for: key)
    } else {
      quotes.remove(key)
    }
  }

  /// Drops every draft, as signing out does: they're the owner's words, kept in the clear.
  func forget() {
    drafts = DraftCache(limit: 64)
    chatImages = DraftCache(limit: 16)
    quotes = DraftCache(limit: 16)
    writing?.cancel()
    writing = nil
    UserDefaults.standard.removeObject(forKey: Self.storageKey)
  }

  private func persistSoon() {
    writing?.cancel()
    writing = Task {
      try? await Task.sleep(for: Self.writePause)

      if !Task.isCancelled { persist() }
    }
  }

  private func writeWaiting() {
    if writing != nil { persist() }
  }

  private func persist() {
    writing?.cancel()
    writing = nil
    UserDefaults.standard.set(drafts.storage, forKey: Self.storageKey)
  }
}
