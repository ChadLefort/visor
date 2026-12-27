import Foundation
import VisorKit

#if canImport(UIKit)
  import UIKit
#else
  import AppKit
#endif

struct ComposerStash: Codable, Equatable {
  var content: String
  var images: [ImageAttachment]
  var files: [UploadedFile]
  var fileMentions: [FileMention]

  static let empty = ComposerStash(content: "", images: [], files: [], fileMentions: [])

  var isEmpty: Bool {
    content.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && images.isEmpty && files.isEmpty
  }

  static func joined(_ first: ComposerStash, _ second: ComposerStash) -> ComposerStash {
    let text = [first.content, second.content].filter { !$0.isEmpty }.joined(separator: "\n\n")

    return ComposerStash(
      content: text, images: first.images + second.images, files: first.files + second.files,
      fileMentions: first.fileMentions + second.fileMentions)
  }
}

struct FileDraft {
  let text: String
  let revision: String?
}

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
  private static let stashStorageKey = "visor.composer.stashes"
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
  private var stashes: DraftCache<ComposerStash>
  private var chatImages = DraftCache<[ImageAttachment]>(limit: 16)
  private var chatFiles = DraftCache<[UploadedFile]>(limit: 16)
  private var chatFileMentions = DraftCache<[FileMention]>(limit: 32)
  private var quotes = DraftCache<String>(limit: 16)
  private var fileDrafts = DraftCache<FileDraft>(limit: 16)
  private var newChats: [String: ComposerDraft] = [:]
  private var writing: Task<Void, Never>?

  private init() {
    let saved = UserDefaults.standard.dictionary(forKey: Self.storageKey) as? [String: String] ?? [:]
    let savedStashes: [String: ComposerStash] =
      UserDefaults.standard.data(forKey: Self.stashStorageKey)
      .flatMap { try? JSONDecoder().decode([String: ComposerStash].self, from: $0) } ?? [:]

    drafts = DraftCache(initial: saved, limit: 64)
    stashes = DraftCache(initial: savedStashes, limit: 32)
    _ = NotificationCenter.default.addObserver(forName: Self.leaving, object: nil, queue: .main) { [self] _ in
      MainActor.assumeIsolated { writeWaiting() }
    }
  }

  static func chatKey(_ key: String, instance: String?) -> String {
    "chat:\(instance ?? "home"):\(key)"
  }

  func newChat(in project: String, on server: URL?) -> ComposerDraft {
    let key = "new-chat:\(server?.absoluteString ?? ""):\(project)"

    if let open = newChats[key] { return open }

    let draft = ComposerDraft(key: key)

    newChats[key] = draft

    return draft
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

  func files(for key: String) -> [UploadedFile] {
    chatFiles[key] ?? []
  }

  func setFiles(_ files: [UploadedFile], for key: String) {
    if files.isEmpty {
      chatFiles.remove(key)
    } else {
      chatFiles.set(files, for: key)
    }
  }

  func fileMentions(for key: String) -> [FileMention] {
    chatFileMentions[key] ?? []
  }

  func setFileMentions(_ mentions: [FileMention], for key: String) {
    if mentions.isEmpty {
      chatFileMentions.remove(key)
    } else {
      chatFileMentions.set(mentions, for: key)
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

  static func fileKey(_ path: String, in directory: CodeDirectory, on server: URL?) -> String {
    "file:\(server?.absoluteString ?? ""):\(directory.path):\(path)"
  }

  func fileDraft(for key: String) -> FileDraft? { fileDrafts[key] }

  func setFileDraft(_ draft: FileDraft?, for key: String) {
    if let draft { fileDrafts.set(draft, for: key) } else { fileDrafts.remove(key) }
  }

  func hasStash(for key: String) -> Bool {
    stashes[key] != nil
  }

  func swapStash(_ current: ComposerStash, for key: String) -> ComposerStash? {
    let parked = stashes.remove(key)

    if parked == nil && current.isEmpty { return nil }

    if !current.isEmpty { stashes.set(current, for: key) }

    persistStashes()

    return parked ?? .empty
  }

  func takeStash(for key: String) -> ComposerStash? {
    guard let parked = stashes.remove(key) else { return nil }

    persistStashes()

    return parked
  }

  /// Drops every draft, as signing out does: they're the owner's words, kept in the clear.
  func forget() {
    drafts = DraftCache(limit: 64)
    stashes = DraftCache(limit: 32)
    chatImages = DraftCache(limit: 16)
    chatFiles = DraftCache(limit: 16)
    chatFileMentions = DraftCache(limit: 32)
    quotes = DraftCache(limit: 16)
    fileDrafts = DraftCache(limit: 16)
    newChats = [:]
    writing?.cancel()
    writing = nil
    UserDefaults.standard.removeObject(forKey: Self.storageKey)
    UserDefaults.standard.removeObject(forKey: Self.stashStorageKey)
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

  private func persistStashes() {
    if stashes.storage.isEmpty {
      UserDefaults.standard.removeObject(forKey: Self.stashStorageKey)
    } else if let encoded = try? JSONEncoder().encode(stashes.storage) {
      UserDefaults.standard.set(encoded, forKey: Self.stashStorageKey)
    }
  }
}
