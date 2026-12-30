import Foundation

@MainActor
public final class QueryStore {
  static let retries = 2
  static let backoff = Duration.seconds(1)
  static let unwatchedLimit = 150
  static let settle = Duration.seconds(2)

  public private(set) var client: VisorClient?
  public var paused = false
  let disk: QueryDisk?
  let now: @Sendable () -> Date
  private var cells: [QueryKey: any StoredQuery] = [:]
  private var journal: [QueryKey: @MainActor () -> Void]?
  private var settling: [QueryKey: Data] = [:]
  private var lines: [QueryKey: Task<Void, Never>] = [:]

  public init(client: VisorClient?, disk: QueryDisk?, now: @escaping @Sendable () -> Date = Date.init) {
    self.client = client
    self.disk = disk
    self.now = now
  }

  public func use(_ client: VisorClient) {
    guard self.client !== client else { return }

    self.client = client

    // oxlint-disable-next-line visor/comments -- a cell with no `every` would otherwise stay empty for good
    // A read drops an answer the old client gave, so whatever it was still reading is asked again.
    for cell in cells.values where cell.fetching { cell.invalidate() }
  }

  public subscript<Page>(_ query: PagedQuery<Page>) -> Pages<Page> {
    if let cell = cells[query.key] as? Pages<Page> {
      cell.touch()

      return cell
    }

    let cell = Pages(query, store: self)

    trim()
    cells[query.key] = cell

    return cell
  }

  func reading<T>(_ client: VisorClient, _ read: () async throws -> T) async throws -> T {
    var attempt = 1

    while true {
      do {
        return try await read()
      } catch {
        guard let failure = VisorError.reaching(client.host, failed: error), failure.transient, attempt <= Self.retries,
          !Task.isCancelled
        else { throw error }

        Log.query.info("retrying transient failure attempt=\(attempt) kind=\(Log.errorType(failure), privacy: .public)")
        try await Task.sleep(for: Self.backoff * attempt)
        attempt += 1
      }
    }
  }

  public subscript<Value>(_ query: Query<Value>) -> Cached<Value> {
    if let cell = cells[query.key] as? Cached<Value> {
      cell.touch()

      return cell
    }

    let cell = Cached(query, store: self)

    trim()
    cells[query.key] = cell

    return cell
  }

  public func load<Value>(_ queries: [Query<Value>]) async {
    await withTaskGroup(of: Void.self) { group in
      for cell in queries.map({ self[$0] }) { group.addTask { await cell.load() } }
    }
  }

  public func fetch<Value>(_ query: Query<Value>) async throws -> Value {
    let cell = self[query]

    if let value = cell.fresh {
      Log.query.debug("cache hit memory key=\(query.key.logLabel, privacy: .public)")

      return value
    }

    await cell.revalidate(force: false)

    try Task.checkCancellation()

    if let value = cell.value, cell.problem == nil { return value }

    throw VisorError(status: 0, message: cell.problem ?? "Visor didn't answer.", kind: .unreachable)
  }

  public func known<Value>(_ query: Query<Value>) async throws -> Value {
    if let value = self[query].value { return value }

    return try await fetch(query)
  }

  public func set<Value>(_ query: Query<Value>, _ value: Value) {
    let cell = self[query]

    if journal != nil, journal?[query.key] == nil { journal?[query.key] = cell.snapshot() }

    cell.set(value)
  }

  public func set<Value>(_ query: Query<Value>, _ value: Value, saving data: Data) {
    set(query, value)

    guard query.restore != nil else { return }

    let waiting = settling[query.key] != nil

    settling[query.key] = data

    guard !waiting else { return }

    Task {
      try? await Task.sleep(for: Self.settle)

      if let data = settling.removeValue(forKey: query.key) { save(data, for: query.key) }
    }
  }

  public func update<Value>(_ query: Query<Value>, _ change: (inout Value) -> Void) {
    guard var value = self[query].answered else { return }

    change(&value)
    set(query, value)
  }

  public func update<Page>(_ query: PagedQuery<Page>, _ change: (inout [Page]) -> Void) {
    let cell = self[query]

    guard !cell.pages.isEmpty else { return }

    if journal != nil, journal?[query.key] == nil { journal?[query.key] = cell.snapshot() }

    var pages = cell.pages

    change(&pages)
    cell.set(pages)
  }

  public func invalidate(_ prefix: QueryKey) {
    var count = 0

    for (key, cell) in cells where key.starts(with: prefix) {
      cell.invalidate()
      count += 1
    }

    if count > 0 { Log.query.debug("invalidate key=\(prefix.logLabel, privacy: .public) cells=\(count)") }
  }

  public func clear(_ prefix: QueryKey) {
    let gone = cells.filter { $0.key.starts(with: prefix) }
    let disk = disk

    for key in gone.keys { settling[key] = nil }

    Task { await disk?.remove(group: prefix.fileGroup) }

    for cell in gone.values { cell.clear() }
  }

  public func refetchStale() {
    for cell in cells.values where cell.watched && cell.stale {
      Task { await cell.revalidate(force: false) }
    }
  }

  public func mutate<Result>(_ mutation: Mutation<Result>) async throws -> Result {
    guard let client else { throw VisorError(status: 401, message: "Sign in to Visor first.") }

    journal = [:]
    mutation.edit?(self)

    let undo = journal ?? [:]

    journal = nil

    let unshow = mutation.show?(self)

    defer {
      unshow?()
      for key in mutation.invalidates { invalidate(key) }
    }

    do {
      let result = try await inLine(mutation.line) { try await mutation.send(client) }

      mutation.sent?(self, result)

      return result
    } catch {
      if !undo.isEmpty {
        Log.query.error(
          "optimistic rollback keys=\(undo.count) error=\(Log.errorType(error), privacy: .public)")
      }
      for restore in undo.values { restore() }

      throw error
    }
  }

  private func inLine<Result: Sendable>(
    _ line: QueryKey?, _ send: @escaping @Sendable () async throws -> Result
  ) async throws -> Result {
    guard let line else { return try await send() }

    let before = lines[line]
    let turn = Task {
      await before?.value

      return try await send()
    }

    lines[line] = Task { _ = await turn.result }

    return try await turn.value
  }

  public func signedIn(as user: String) async {
    guard await disk?.claim(user) == true else { return }

    for cell in cells.values { cell.clear() }
  }

  public func forget() {
    client = nil
    cells = [:]
    settling = [:]

    let disk = disk

    Task { await disk?.wipe() }
  }

  func save(_ data: Data, for key: QueryKey) {
    let disk = disk

    Task { await disk?.write(data, for: key) }
  }

  private func trim() {
    let moment = now()

    for (key, cell) in cells where cell.unused && moment.timeIntervalSince(cell.lastUsed) >= cell.kept.seconds {
      cells[key] = nil
    }

    let unused = cells.values.filter(\.unused).sorted { $0.lastUsed < $1.lastUsed }

    for cell in unused.prefix(max(unused.count - Self.unwatchedLimit, 0)) { cells[cell.key] = nil }
  }
}
