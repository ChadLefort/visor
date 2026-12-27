import Foundation

public struct ScheduledItem: Sendable, Hashable, Identifiable {
  public let id: String
  let name: String
  let context: [String: JSONValue]
  let at: Date?
  let zone: TimeZone

  public init(_ todo: OwnerTodo) {
    id = todo.seriesID
    name = todo.title
    context = Self.context(todos: [todo.seriesID], conversations: todo.conversationKeys)
    at = todo.due
    zone = todo.timeZone.flatMap(TimeZone.init(identifier:)) ?? .current
  }

  public init(_ event: VisorEvent) {
    id = event.id
    name = event.title
    context = Self.context(
      todos: event.links?.todoIds, events: [event.id], conversations: event.links?.conversationKeys)
    at = nil
    zone = event.time.timeZone.flatMap(TimeZone.init(identifier:)) ?? .current
  }

  private static func context(
    todos: [String]? = nil, events: [String]? = nil, conversations: [String]? = nil
  ) -> [String: JSONValue] {
    let named = ["todoIds": todos, "eventIds": events, "conversationKeys": conversations]

    return named.compactMapValues { ids in
      ids.flatMap { $0.isEmpty ? nil : .array($0.map(JSONValue.string)) }
    }
  }
}

extension Cron {
  public var finished: Bool {
    guard case .once = schedule else { return false }

    return nextRun == nil && runs?.isEmpty == false
  }

  public func next(enabled: Bool, _ words: (String) -> String) -> String {
    guard enabled, let nextRunAt else { return finished ? "Done" : "Off" }

    return words(nextRunAt)
  }

  public func covers(_ item: ScheduledItem.ID) -> Bool {
    ["todoIds", "eventIds"].contains { kind in
      stored["context"]?[kind]?.array?.contains { $0.string == item } == true
    }
  }
}
