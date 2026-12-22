import Foundation

public struct Query<Value: Sendable>: Sendable {
  public struct Answer: Sendable {
    let value: Value?
    let version: Version?
    let saved: Bool
  }

  struct Version: Sendable {
    let tag: String?
    let data: Data
  }

  public let key: QueryKey
  public var fresh: Duration
  public var kept: Duration
  public var every: Duration?
  let read: @Sendable (VisorClient, Version?) async throws -> Answer
  let restore: (@Sendable (Data) throws -> Value)?

  public init(
    _ key: QueryKey, fresh: Duration? = nil, kept: Duration = .seconds(300), every: Duration? = nil,
    read: @escaping @Sendable (VisorClient) async throws -> Value
  ) {
    self.key = key
    self.fresh = fresh ?? .standardFreshness
    self.kept = kept
    self.every = every
    self.read = { client, _ in Answer(value: try await read(client), version: nil, saved: false) }
    restore = nil
  }

  init(
    _ key: QueryKey, fresh: Duration, kept: Duration, every: Duration?,
    read: @escaping @Sendable (VisorClient, Version?) async throws -> Answer,
    restore: (@Sendable (Data) throws -> Value)?
  ) {
    self.key = key
    self.fresh = fresh
    self.kept = kept
    self.every = every
    self.read = read
    self.restore = restore
  }

  public static func get(
    _ key: QueryKey, _ path: String, fresh: Duration? = nil, kept: Duration = .seconds(300),
    every: Duration? = nil, saved: Bool = true
  ) -> Query where Value: Decodable {
    get(key, path, as: Value.self, fresh: fresh, kept: kept, every: every, saved: saved) { $0 }
  }

  public static func get<Wire: Decodable & Sendable>(
    _ key: QueryKey, _ path: String, as wire: Wire.Type, fresh: Duration? = nil, kept: Duration = .seconds(300),
    every: Duration? = nil, saved: Bool = true, shape: @escaping @Sendable (Wire) throws -> Value
  ) -> Query {
    let decode: @Sendable (Data) throws -> Value = { try shape(VisorClient.decoder.decode(Wire.self, from: $0)) }

    return Query(
      key, fresh: fresh ?? .standardFreshness, kept: kept, every: every,
      read: { client, last in
        guard let answer = try await client.conditional(path, tag: last?.tag) else {
          return Answer(value: nil, version: last, saved: false)
        }

        return Answer(
          value: try decode(answer.data), version: Version(tag: answer.tag, data: answer.data), saved: saved)
      },
      restore: saved ? decode : nil)
  }

  public func run(on client: VisorClient) async throws -> Value {
    guard let value = try await read(client, nil).value else {
      throw VisorError(status: 304, message: "Visor sent nothing new.")
    }

    return value
  }
}

public struct Mutation<Result: Sendable>: Sendable {
  let send: @Sendable (VisorClient) async throws -> Result
  private(set) var edit: (@MainActor @Sendable (QueryStore) -> Void)?
  private(set) var sent: (@MainActor @Sendable (QueryStore, Result) -> Void)?
  private(set) var show: (@MainActor @Sendable (QueryStore) -> @MainActor () -> Void)?
  private(set) var line: QueryKey?
  private(set) var invalidates: [QueryKey] = []

  public init(_ send: @escaping @Sendable (VisorClient) async throws -> Result) {
    self.send = send
  }

  public func invalidating(_ keys: QueryKey...) -> Mutation {
    var next = self

    next.invalidates += keys

    return next
  }

  public func editing(_ edit: @escaping @MainActor @Sendable (QueryStore) -> Void) -> Mutation {
    var next = self

    next.edit = edit

    return next
  }

  /// Shows the change over whatever Visor answers until it's saved, and takes only this change back if it fails.
  public func showing<Value>(_ query: Query<Value>, _ change: @escaping @Sendable (Value) -> Value) -> Mutation {
    var next = self

    next.show = { $0[query].show(change) }

    return next
  }

  /// Runs after every change asked for before it under the same key, so Visor ends on the last choice.
  public func inTurn(_ line: QueryKey) -> Mutation {
    var next = self

    next.line = line

    return next
  }

  public func settling(_ sent: @escaping @MainActor @Sendable (QueryStore, Result) -> Void) -> Mutation {
    var next = self

    next.sent = sent

    return next
  }

  public func run(on client: VisorClient) async throws -> Result { try await send(client) }
}
