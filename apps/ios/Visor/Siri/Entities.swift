import AppIntents
import CoreSpotlight
import Foundation
import VisorKit

nonisolated protocol SearchEntity: IndexedEntity where ID == String {
  var item: SearchItem { get }
  var title: String { get }
  var subtitle: String { get }
  var url: URL { get }
  static var symbol: String { get }

  init(_ item: SearchItem)
}

nonisolated extension SearchEntity {
  var id: String { item.id }

  var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(
      title: "\(title)", subtitle: "\(subtitle)", image: .init(systemName: Self.symbol),
      synonyms: item.synonyms.map { "\($0)" })
  }

  var attributeSet: CSSearchableItemAttributeSet {
    let attributes = CSSearchableItemAttributeSet()

    attributes.contentDescription = item.text
    attributes.keywords = item.synonyms
    attributes.dueDate = item.due
    attributes.url = url

    return attributes
  }
}

nonisolated struct ConversationEntity: SearchEntity {
  static let typeDisplayRepresentation = TypeDisplayRepresentation(
    name: "Visor conversation", numericFormat: "\(placeholder: .int) Visor conversations",
    synonyms: ["ticket", "chat", "run"])
  static let defaultQuery = ConversationQuery()
  static let symbol = "bubble.left.and.text.bubble.right"

  let item: SearchItem

  @ComputedProperty(title: "Title") var title: String { item.title }
  @ComputedProperty(title: "Subtitle") var subtitle: String { item.subtitle }
  @ComputedProperty(title: "URL") var url: URL { item.link.url }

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
    SpotlightIndex.suggested(try await SiriData.dashboard()).map(ConversationEntity.init)
  }

  func reindexEntities(for identifiers: [String], indexDescription: CSSearchableIndexDescription) async throws {
    try await SpotlightIndex.reindex()
  }

  func reindexAllEntities(indexDescription: CSSearchableIndexDescription) async throws {
    try await SpotlightIndex.reindex()
  }
}

nonisolated struct PullRequestEntity: SearchEntity {
  static let typeDisplayRepresentation = TypeDisplayRepresentation(
    name: "Visor pull request", numericFormat: "\(placeholder: .int) Visor pull requests")
  static let defaultQuery = PullRequestQuery()
  static let symbol = "arrow.triangle.pull"

  let item: SearchItem

  @ComputedProperty(title: "Title") var title: String { item.title }
  @ComputedProperty(title: "Subtitle") var subtitle: String { item.subtitle }
  @ComputedProperty(title: "URL") var url: URL { item.link.url }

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

nonisolated struct TodoEntity: SearchEntity {
  static let typeDisplayRepresentation = TypeDisplayRepresentation(
    name: "Visor todo", numericFormat: "\(placeholder: .int) Visor todos")
  static let defaultQuery = TodoQuery()
  static let symbol = "checkmark.square"

  let item: SearchItem

  @ComputedProperty(title: "Title") var title: String { item.title }
  @ComputedProperty(title: "Subtitle") var subtitle: String {
    item.due.map { "Due \($0.formatted(date: .abbreviated, time: .shortened))" } ?? item.subtitle
  }
  @ComputedProperty(title: "URL") var url: URL { item.link.url }
  @ComputedProperty(title: "Due Date") var dueDate: Date? { item.due }

  init(_ item: SearchItem) { self.item = item }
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

struct NeedEntity: TransientAppEntity {
  static let typeDisplayRepresentation = TypeDisplayRepresentation(
    name: "Visor need", numericFormat: "\(placeholder: .int) Visor needs")

  @Property(title: "Title") var title: String
  @Property(title: "Kind") var kind: String
  @Property(title: "Detail") var detail: String
  @Property(title: "Conversation") var conversation: ConversationEntity?
  @Property(title: "URL") var url: URL?

  init() {
    title = ""
    kind = NeedKind.other.rawValue
    detail = ""
    conversation = nil
    url = nil
  }

  init(_ row: NeedRow, conversation: ConversationEntity? = nil) {
    title = row.title
    kind = row.need.rawValue
    detail = row.subtitle
    self.conversation = conversation
    url = (row.instance == nil ? row.link : nil)?.url
  }

  var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(
      title: "\(title)",
      subtitle: "\(detail)",
      image: .init(systemName: (NeedKind(rawValue: kind) ?? .other).symbol))
  }
}
