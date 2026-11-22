import AppIntents
import CoreSpotlight
import VisorKit

/// An entity Spotlight indexes and Siri names, read from a `SearchItem`.
nonisolated protocol SearchEntity: IndexedEntity where ID == String {
  var item: SearchItem { get }
  /// The line under the title.
  var subtitle: String { get }
  static var symbol: String { get }

  init(_ item: SearchItem)
}

nonisolated extension SearchEntity {
  var id: String { item.id }
  var subtitle: String { item.subtitle }

  var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(
      title: "\(item.title)", subtitle: "\(subtitle)", image: .init(systemName: Self.symbol),
      synonyms: item.synonyms.map { "\($0)" })
  }

  var attributeSet: CSSearchableItemAttributeSet {
    let attributes = CSSearchableItemAttributeSet()

    attributes.contentDescription = item.text
    attributes.keywords = item.synonyms
    attributes.dueDate = item.due

    return attributes
  }
}

/// A ticket, chat or task: what "How's TEST-428 doing?" and "Approve TEST-428" name.
nonisolated struct ConversationEntity: SearchEntity {
  static let typeDisplayRepresentation = TypeDisplayRepresentation(
    name: "Visor conversation", numericFormat: "\(placeholder: .int) Visor conversations",
    synonyms: ["ticket", "chat", "run"])
  static let defaultQuery = ConversationQuery()
  static let symbol = "bubble.left.and.text.bubble.right"

  let item: SearchItem

  init(_ item: SearchItem) { self.item = item }

  /// What a person calls it out loud: its key, or its title for a chat.
  var name: String { item.synonyms.first ?? item.title }
}

nonisolated struct ConversationQuery: EntityStringQuery, IndexedEntityQuery {
  func entities(for identifiers: [String]) async throws -> [ConversationEntity] {
    let dashboard = try await SiriData.dashboard()

    return identifiers.compactMap(dashboard.conversation).map { ConversationEntity(SearchItems.item($0)) }
  }

  func entities(matching string: String) async throws -> [ConversationEntity] {
    SearchItems.matching(string, in: SearchItems.conversations(try await SiriData.dashboard())).map(
      ConversationEntity.init)
  }

  /// What Siri offers and matches spoken names against: the most recently active.
  func suggestedEntities() async throws -> [ConversationEntity] {
    SearchItems.conversations(try await SiriData.dashboard()).prefix(30).map(ConversationEntity.init)
  }

  func reindexEntities(for identifiers: [String], indexDescription: CSSearchableIndexDescription) async throws {
    try await SpotlightIndex.reindex()
  }

  func reindexAllEntities(indexDescription: CSSearchableIndexDescription) async throws {
    try await SpotlightIndex.reindex()
  }
}

/// A pull request a conversation links, which opens on GitHub's screen.
nonisolated struct PullRequestEntity: SearchEntity {
  static let typeDisplayRepresentation = TypeDisplayRepresentation(
    name: "Visor pull request", numericFormat: "\(placeholder: .int) Visor pull requests")
  static let defaultQuery = PullRequestQuery()
  static let symbol = "arrow.triangle.pull"

  let item: SearchItem

  init(_ item: SearchItem) { self.item = item }
}

nonisolated struct PullRequestQuery: IndexedEntityQuery {
  func entities(for identifiers: [String]) async throws -> [PullRequestEntity] {
    let items = SearchItems.pullRequests(try await SiriData.dashboard())

    return identifiers.compactMap { id in items.first { $0.id == id } }.map(PullRequestEntity.init)
  }

  func suggestedEntities() async throws -> [PullRequestEntity] {
    SearchItems.pullRequests(try await SiriData.dashboard()).map(PullRequestEntity.init)
  }

  func reindexEntities(for identifiers: [String], indexDescription: CSSearchableIndexDescription) async throws {
    try await SpotlightIndex.reindex()
  }

  func reindexAllEntities(indexDescription: CSSearchableIndexDescription) async throws {
    try await SpotlightIndex.reindex()
  }
}

/// One of the owner's open todos, which opens Todos.
nonisolated struct TodoEntity: SearchEntity {
  static let typeDisplayRepresentation = TypeDisplayRepresentation(
    name: "Visor todo", numericFormat: "\(placeholder: .int) Visor todos")
  static let defaultQuery = TodoQuery()
  static let symbol = "checkmark.square"

  let item: SearchItem

  init(_ item: SearchItem) { self.item = item }

  var subtitle: String {
    item.due.map { "Due \($0.formatted(date: .abbreviated, time: .shortened))" } ?? item.subtitle
  }
}

nonisolated struct TodoQuery: IndexedEntityQuery {
  func entities(for identifiers: [String]) async throws -> [TodoEntity] {
    let items = SearchItems.todos(try await SiriData.dashboard())

    return identifiers.compactMap { id in items.first { $0.id == id } }.map(TodoEntity.init)
  }

  func suggestedEntities() async throws -> [TodoEntity] {
    SearchItems.todos(try await SiriData.dashboard()).map(TodoEntity.init)
  }

  func reindexEntities(for identifiers: [String], indexDescription: CSSearchableIndexDescription) async throws {
    try await SpotlightIndex.reindex()
  }

  func reindexAllEntities(indexDescription: CSSearchableIndexDescription) async throws {
    try await SpotlightIndex.reindex()
  }
}
