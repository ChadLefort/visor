import AppIntents
import CoreSpotlight
import Foundation
import VisorKit

nonisolated protocol SearchEntity: IndexedEntity where ID == String {
  var item: SearchItem { get }
  var title: String { get }
  var subtitle: String { get }
  var url: URL { get }
  static var image: DisplayRepresentation.Image { get }

  init(_ item: SearchItem)
}

nonisolated extension SearchEntity {
  var id: String { item.id }

  var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(
      title: "\(title)", subtitle: "\(subtitle)", image: Self.image,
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
  static var image: DisplayRepresentation.Image { .init(systemName: "bubble.left.and.text.bubble.right") }

  let item: SearchItem

  @ComputedProperty(title: "Title") var title: String { item.title }
  @ComputedProperty(title: "Subtitle") var subtitle: String { item.subtitle }
  @ComputedProperty(title: "URL") var url: URL { item.link.url }

  init(_ item: SearchItem) { self.item = item }

  var name: String { item.synonyms.first ?? item.title }
}

nonisolated struct ConversationQuery: EntityStringQuery, IndexedEntityQuery {
  func entities(for identifiers: [String]) async throws -> [ConversationEntity] {
    var dashboard = try await SiriData.dashboard()

    // oxlint-disable-next-line visor/comments -- Shortcuts chains intents faster than the dashboard streams
    // A chat another intent just started, as a Shortcut chains them, isn't in the streamed dashboard yet.
    if identifiers.contains(where: { dashboard.conversation($0) == nil }) {
      dashboard = try await SiriData.dashboard(fresh: true)
    }

    return identifiers.compactMap(dashboard.conversation).map { ConversationEntity(SearchItems.item($0)) }
  }

  func entities(matching string: String) async throws -> [ConversationEntity] {
    SearchItems.matching(string, in: SearchItems.conversations(try await SiriData.dashboard())).map(
      ConversationEntity.init)
  }

  func suggestedEntities() async throws -> [ConversationEntity] {
    SpotlightIndex.suggested(try await SiriData.dashboard()).map(ConversationEntity.init)
  }

  func reindexEntities(for identifiers: [String], indexDescription: CSSearchableIndexDescription) async throws {
    try await SpotlightIndex.shared.reindex()
  }

  func reindexAllEntities(indexDescription: CSSearchableIndexDescription) async throws {
    try await SpotlightIndex.shared.reindex()
  }
}

nonisolated struct PullRequestEntity: SearchEntity {
  static let typeDisplayRepresentation = TypeDisplayRepresentation(
    name: "Visor pull request", numericFormat: "\(placeholder: .int) Visor pull requests")
  static let defaultQuery = PullRequestQuery()
  static var image: DisplayRepresentation.Image { .init(named: BrandMark.github.rawValue, isTemplate: true) }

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
    try await SpotlightIndex.shared.reindex()
  }

  func reindexAllEntities(indexDescription: CSSearchableIndexDescription) async throws {
    try await SpotlightIndex.shared.reindex()
  }
}

nonisolated struct TodoEntity: SearchEntity {
  static let typeDisplayRepresentation = TypeDisplayRepresentation(
    name: "Visor todo", numericFormat: "\(placeholder: .int) Visor todos")
  static let defaultQuery = TodoQuery()
  static var image: DisplayRepresentation.Image { .init(systemName: "checkmark.square") }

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
    try await SpotlightIndex.shared.reindex()
  }

  func reindexAllEntities(indexDescription: CSSearchableIndexDescription) async throws {
    try await SpotlightIndex.shared.reindex()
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
  private var mark: NeedMark?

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
    mark = row.needMark
    detail = row.subtitle
    self.conversation = conversation
    url = row.localLink?.url
  }

  var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(
      title: "\(title)",
      subtitle: "\(detail)",
      image: mark?.brand.map { .init(named: $0.rawValue, isTemplate: true) }
        ?? .init(systemName: mark?.symbol ?? (NeedKind(rawValue: kind) ?? .other).symbol))
  }
}
