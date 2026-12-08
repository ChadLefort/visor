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

/// Keeps Spotlight's copy of Visor's conversations, pull requests and todos in step with the
/// dashboard, telling it only what changed. Each launch starts it over, since what went while the app
/// was closed isn't known.
final class SpotlightIndex {
  static let shared = SpotlightIndex(writer: SpotlightWriter())

  private let writer: any SearchIndexWriter
  private var indexed: [SearchItem]?
  private var named: [String] = []
  private(set) var work: Task<Void, Never>?

  init(writer: any SearchIndexWriter) { self.writer = writer }

  nonisolated static func suggested(_ dashboard: Dashboard) -> [SearchItem] {
    Array(SearchItems.conversations(dashboard).prefix(30))
  }

  func update(_ dashboard: Dashboard) {
    let items = SearchItems.all(dashboard)
    let changes = indexed.map { SearchIndexChanges(from: $0, to: items) }

    if changes?.isEmpty != true {
      indexed = items
      queue { [writer] in
        if let changes {
          try await Self.apply(changes, to: writer)
        } else {
          try await Self.replace(with: items, in: writer)
        }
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
    queue { [writer] in try await Self.removeAll(from: writer) }
  }

  func reindex() async throws {
    let items = SearchItems.all(try await SiriData.dashboard(fresh: true))

    indexed = items
    try await Self.replace(with: items, in: writer)
  }

  private func queue(_ write: @escaping @Sendable () async throws -> Void) {
    let previous = work

    work = Task {
      await previous?.value

      do { try await write() } catch { indexed = nil }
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
