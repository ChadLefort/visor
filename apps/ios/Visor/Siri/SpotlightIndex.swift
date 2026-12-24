import AppIntents
import CoreSpotlight
import VisorKit

nonisolated protocol SearchIndexWriter: Sendable {
  func index<Entity: SearchEntity>(_ entities: [Entity]) async throws
  func delete<Entity: SearchEntity>(_ ids: [String], of type: Entity.Type) async throws
  func deleteAll<Entity: SearchEntity>(of type: Entity.Type) async throws
}

nonisolated private struct SpotlightWriter: SearchIndexWriter {
  private var spotlight: CSSearchableIndex { CSSearchableIndex(name: "visor") }

  func index<Entity: SearchEntity>(_ entities: [Entity]) async throws {
    try await spotlight.indexAppEntities(entities)
  }

  func delete<Entity: SearchEntity>(_ ids: [String], of type: Entity.Type) async throws {
    try await spotlight.deleteAppEntities(identifiedBy: ids, ofType: type)
  }

  func deleteAll<Entity: SearchEntity>(of type: Entity.Type) async throws {
    try await spotlight.deleteAppEntities(ofType: type)
  }
}

/// What Spotlight holds, kept for the next launch to compare with. Another build may index the same
/// items differently, so it doesn't count there.
nonisolated struct IndexedFile: Sendable {
  nonisolated private struct Contents: Codable {
    let build: String
    let items: [SearchItem.Key: String]
  }

  let url: URL
  var build = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? ""

  @concurrent func changes(to items: [SearchItem]) async -> SearchIndexChanges? {
    guard let data = try? Data(contentsOf: url), let kept = try? JSONDecoder().decode(Contents.self, from: data),
      kept.build == build
    else { return nil }

    return SearchIndexChanges(from: kept.items, to: items)
  }

  @concurrent func write(_ items: [SearchItem]) async throws {
    try JSONEncoder().encode(Contents(build: build, items: SearchItem.fingerprints(items)))
      .write(to: url, options: .atomic)
  }

  func remove() { try? FileManager.default.removeItem(at: url) }
}

/// Keeps Spotlight's copy of Visor's conversations, pull requests and todos in step with the
/// dashboard, telling it only what changed.
final class SpotlightIndex {
  static let shared = SpotlightIndex(
    writer: SpotlightWriter(), kept: IndexedFile(url: .cachesDirectory.appending(path: "spotlight.json")))

  private let writer: any SearchIndexWriter
  private let kept: IndexedFile
  private var indexed: [SearchItem]?
  private var named: [String] = []
  private(set) var work: Task<Void, Never>?

  init(writer: any SearchIndexWriter, kept: IndexedFile) {
    self.writer = writer
    self.kept = kept
  }

  nonisolated static func suggested(_ dashboard: Dashboard) -> [SearchItem] {
    Array(SearchItems.conversations(dashboard).prefix(30))
  }

  func update(_ dashboard: Dashboard) {
    let items = SearchItems.all(dashboard)
    let changes = indexed.map { SearchIndexChanges(from: $0, to: items) }

    if changes?.isEmpty != true {
      indexed = items
      queue { [writer, kept] in
        let known = if let changes { changes } else { await kept.changes(to: items) }

        // Gone while Spotlight changes, so a launch after the app was closed halfway starts over.
        kept.remove()

        if let known {
          try await Self.apply(known, to: writer)
        } else {
          try await Self.replace(with: items, in: writer)
        }

        try await kept.write(items)
      }
    }

    let names = Self.suggested(dashboard).map(\.title)

    if names != named {
      named = names
      VisorShortcuts.updateAppShortcutParameters()
    }
  }

  func clear() {
    indexed = []
    named = []
    queue { [writer, kept] in
      kept.remove()
      try await Self.removeAll(from: writer)
    }
  }

  func reindex() async throws {
    let items = SearchItems.all(try await SiriData.dashboard(fresh: true))

    indexed = items
    kept.remove()
    try await Self.replace(with: items, in: writer)
    try await kept.write(items)
  }

  private func queue(_ write: @escaping @Sendable () async throws -> Void) {
    let previous = work

    work = Task {
      await previous?.value

      do {
        try await write()
      } catch {
        indexed = nil
        kept.remove()
      }
    }
  }

  nonisolated private static func replace(with items: [SearchItem], in writer: any SearchIndexWriter) async throws {
    try await removeAll(from: writer)
    try await apply(SearchIndexChanges(from: [], to: items), to: writer)
  }

  nonisolated private static func removeAll(from writer: any SearchIndexWriter) async throws {
    try await writer.deleteAll(of: ConversationEntity.self)
    try await writer.deleteAll(of: PullRequestEntity.self)
    try await writer.deleteAll(of: TodoEntity.self)
  }

  nonisolated private static func apply(_ changes: SearchIndexChanges, to writer: any SearchIndexWriter) async throws {
    try await write(ConversationEntity.self, .conversation, changes, to: writer)
    try await write(PullRequestEntity.self, .pullRequest, changes, to: writer)
    try await write(TodoEntity.self, .todo, changes, to: writer)
  }

  nonisolated private static func write<Entity: SearchEntity>(
    _ type: Entity.Type, _ kind: SearchItem.Kind, _ changes: SearchIndexChanges, to writer: any SearchIndexWriter
  ) async throws {
    let changed = changes.changed.filter { $0.kind == kind }.map(Entity.init)
    let removed = changes.removed.filter { $0.kind == kind }.map(\.id)

    if !changed.isEmpty { try await writer.index(changed) }

    if !removed.isEmpty { try await writer.delete(removed, of: type) }
  }
}
