import AppIntents
import CoreSpotlight
import VisorKit

/// Keeps Spotlight's copy of Visor's conversations, pull requests and todos in step with the
/// dashboard, telling it only what changed. Each launch starts it over, since what went while the app
/// was closed isn't known.
enum SpotlightIndex {
  nonisolated private static let name = "visor"
  /// What Spotlight was last told this launch; nil until it's told everything.
  private static var indexed: [SearchItem]?
  private static var work: Task<Void, Never>?
  /// The conversations Siri's phrases were last given, so they're given again only when they change.
  private static var named: [String] = []

  /// The conversations Siri offers and gives its phrases: the most recently active.
  nonisolated static func suggested(_ dashboard: Dashboard) -> [SearchItem] {
    Array(SearchItems.conversations(dashboard).prefix(30))
  }

  /// Called with each dashboard from this phone's own Visor.
  static func update(_ dashboard: Dashboard) {
    let items = SearchItems.all(dashboard)
    let changes = indexed.map { SearchIndexChanges(from: $0, to: items) }

    if changes?.isEmpty != true {
      indexed = items
      queue {
        if let changes { try await apply(changes) } else { try await replace(with: items) }
      }
    }

    let names = suggested(dashboard).map(\.title)

    if names != named {
      named = names
      VisorShortcuts.updateAppShortcutParameters()
    }
  }

  /// Signing out takes everything out of Spotlight.
  static func clear() {
    indexed = []
    named = []
    queue { try await removeAll() }
  }

  /// Spotlight lost its copy and asks for it again.
  static func reindex() async throws {
    let items = SearchItems.all(try await SiriData.dashboard(fresh: true))

    indexed = items
    try await replace(with: items)
  }

  /// Runs index writes one after another; a failed one leaves the next update to tell everything.
  private static func queue(_ write: @escaping () async throws -> Void) {
    let previous = work

    work = Task {
      await previous?.value

      do { try await write() } catch { indexed = nil }
    }
  }

  nonisolated private static func replace(with items: [SearchItem]) async throws {
    try await removeAll()
    try await apply(SearchIndexChanges(from: [], to: items))
  }

  nonisolated private static func removeAll() async throws {
    let index = CSSearchableIndex(name: name)

    try await index.deleteAppEntities(ofType: ConversationEntity.self)
    try await index.deleteAppEntities(ofType: PullRequestEntity.self)
    try await index.deleteAppEntities(ofType: TodoEntity.self)
  }

  nonisolated private static func apply(_ changes: SearchIndexChanges) async throws {
    try await write(ConversationEntity.self, .conversation, changes)
    try await write(PullRequestEntity.self, .pullRequest, changes)
    try await write(TodoEntity.self, .todo, changes)
  }

  nonisolated private static func write<Entity: SearchEntity>(
    _ type: Entity.Type, _ kind: SearchItem.Kind, _ changes: SearchIndexChanges
  ) async throws {
    let changed = changes.changed.filter { $0.kind == kind }.map(Entity.init)
    let removed = changes.removed.filter { $0.kind == kind }.map(\.id)
    let index = CSSearchableIndex(name: name)

    if !changed.isEmpty { try await index.indexAppEntities(changed) }

    if !removed.isEmpty { try await index.deleteAppEntities(identifiedBy: removed, ofType: type) }
  }
}
