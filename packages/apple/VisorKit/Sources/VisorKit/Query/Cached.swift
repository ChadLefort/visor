import Foundation
import Observation

@MainActor
protocol StoredQuery: AnyObject {
  var key: QueryKey { get }
  var unused: Bool { get }
  var lastUsed: Date { get }
  var kept: Duration { get }
  var watched: Bool { get }
  var fetching: Bool { get }
  var stale: Bool { get }
  func invalidate()
  func clear()
  func revalidate(force: Bool) async
}

@MainActor
final class Waiter {
  var gone = false
}

@MainActor
@Observable
public final class Cached<Value: Sendable>: StoredQuery {
  public private(set) var value: Value?
  public private(set) var problem: String?
  public private(set) var fetching = false
  public private(set) var updated: Date?

  @ObservationIgnored private(set) var answered: Value? { didSet { reshow() } }
  @ObservationIgnored private var changes: [(id: Int, change: (Value) -> Value)] = []
  @ObservationIgnored private var changesShown = 0
  @ObservationIgnored let query: Query<Value>
  @ObservationIgnored private weak var store: QueryStore?
  @ObservationIgnored private(set) var lastUsed: Date
  @ObservationIgnored private var watchers = 0
  @ObservationIgnored private var wanting = 0
  @ObservationIgnored private var invalid = false
  @ObservationIgnored private var generation = 0
  @ObservationIgnored private var running: Task<Void, Never>?
  @ObservationIgnored private var fetches = 0
  @ObservationIgnored private var restoring: Task<Void, Never>?
  @ObservationIgnored private var version: Query<Value>.Version?

  init(_ query: Query<Value>, store: QueryStore) {
    self.query = query
    self.store = store
    lastUsed = store.now()
  }

  public var loading: Bool { value == nil && problem == nil }

  var key: QueryKey { query.key }
  var kept: Duration { query.kept }
  var watched: Bool { watchers > 0 }
  var unused: Bool { watchers == 0 && wanting == 0 && changes.isEmpty }

  public var stale: Bool {
    guard !invalid, let updated, let store else { return true }

    return store.now().timeIntervalSince(updated) >= query.fresh.seconds
  }

  /// Holds the answer and reads it again on its interval. A read that comes due waits for `seen`, so a page nobody can
  /// see keeps its answer without asking the server for another.
  public func watch(seen: @MainActor () async -> Void = {}) async {
    watchers += 1
    lastUsed = store?.now() ?? lastUsed

    defer {
      watchers -= 1
      lastUsed = store?.now() ?? lastUsed
    }

    restore()
    await revalidate(force: false)

    while !Task.isCancelled {
      do {
        try await Task.sleep(for: query.every ?? .seconds(86_400))
      } catch {
        return
      }

      guard query.every != nil else { continue }

      await seen()

      if !Task.isCancelled, store?.paused == false { await revalidate(force: true) }
    }
  }

  public func hold() async {
    watchers += 1

    defer {
      watchers -= 1
      lastUsed = store?.now() ?? lastUsed
    }

    restore()

    while !Task.isCancelled {
      do { try await Task.sleep(for: .seconds(86_400)) } catch { return }
    }
  }

  public func kept() async -> Value? {
    restore()
    await restoring?.value

    return value
  }

  public func load() async {
    restore()
    await revalidate(force: false)
  }

  public func refresh() async { await revalidate(force: true) }

  public func poll(
    every interval: Duration, while keepGoing: @autoclosure () -> Bool, seen: @MainActor () async -> Void = {}
  ) async {
    watchers += 1

    defer {
      watchers -= 1
      lastUsed = store?.now() ?? lastUsed
    }

    await load()

    while keepGoing() {
      do { try await Task.sleep(for: interval) } catch { return }

      await seen()
      if !Task.isCancelled { await refresh() }
    }
  }

  func revalidate(force: Bool) async {
    if running == nil {
      guard force || stale else { return }

      start()
    }

    await join()
  }

  func invalidate() {
    invalid = true

    if running != nil {
      generation += 1
      running = nil
      fetching = false
    }

    readAgain()
  }

  func clear() {
    generation += 1
    running = nil
    fetching = false
    changes = []
    answered = nil
    updated = nil
    problem = nil
    version = nil
    restoring = nil
    readAgain()
  }

  func set(_ value: Value) {
    generation += 1
    version = nil
    accept(value)
  }

  func show(_ change: @escaping (Value) -> Value) -> @MainActor () -> Void {
    changesShown += 1

    let id = changesShown

    changes.append((id, change))
    reshow()

    return { [weak self] in
      self?.changes.removeAll { $0.id == id }
      self?.reshow()
    }
  }

  private func reshow() { value = answered.map { changes.reduce($0) { $1.change($0) } } }

  func touch() { lastUsed = store?.now() ?? lastUsed }

  func snapshot() -> @MainActor () -> Void {
    let answered = answered
    let updated = updated

    return { [weak self] in
      guard let self else { return }

      generation += 1
      self.answered = answered
      self.updated = updated
    }
  }

  var fresh: Value? { stale ? nil : value }

  private func accept(_ value: Value) {
    answered = value
    confirm()
  }

  /// The answer it holds is still the server's, so nothing that reads `value` has to draw again.
  private func confirm() {
    updated = store?.now()
    problem = nil
    invalid = false
  }

  private func restore() {
    guard answered == nil, restoring == nil, let decode = query.restore, let disk = store?.disk else { return }

    let started = generation
    let key = query.key

    restoring = Task {
      guard let kept = await disk.read(key, decode), answered == nil, generation == started else { return }

      Log.query.debug("cache hit disk key=\(key.logLabel, privacy: .public)")
      answered = kept
    }
  }

  private func start() {
    fetches += 1

    let number = fetches

    running = Task { await fetch(number) }
  }

  private func readAgain() {
    guard watched || wanting > 0 else { return }

    start()
    Task { await join() }
  }

  /// Waits for the read under way, and for the one that replaces it when the answer is asked again meanwhile.
  private func join() async {
    let waiter = Waiter()

    wanting += 1
    await withTaskCancellationHandler {
      while !waiter.gone, let running { await running.value }
    } onCancel: {
      Task { @MainActor in self.drop(waiter) }
    }
    drop(waiter)
  }

  private func drop(_ waiter: Waiter) {
    guard !waiter.gone else { return }

    waiter.gone = true
    wanting -= 1

    guard wanting == 0, let running else { return }

    running.cancel()
    self.running = nil
    fetching = false
  }

  private func fetch(_ number: Int) async {
    defer {
      if fetches == number {
        fetching = false
        running = nil
      }
    }

    guard let store, let client = store.client else { return }

    let started = generation

    fetching = true
    Log.query.debug("fetch key=\(self.query.key.logLabel, privacy: .public)")

    do {
      let last = answered == nil ? nil : version
      let answer = try await store.reading(client) { try await query.read(client, last) }

      guard generation == started, !Task.isCancelled, store.client === client else { return }

      if let fresh = answer.value {
        accept(fresh)
      } else if answered != nil {
        confirm()
      } else {
        return
      }

      version = answer.version

      if answer.saved, answer.value != nil, let data = answer.version?.data { store.save(data, for: query.key) }
    } catch {
      guard let failure = VisorError.reaching(client.host, failed: error), !Task.isCancelled else { return }

      Log.query.error(
        "fetch failed key=\(self.query.key.logLabel, privacy: .public) error=\(Log.errorType(failure), privacy: .public)"
      )

      if generation == started { problem = failure.message }
    }
  }
}

extension Duration {
  var seconds: Double { Double(components.seconds) + Double(components.attoseconds) / 1e18 }
}

extension VisorError {
  var transient: Bool {
    switch kind {
    case .unreachable: true
    case .server: status >= 500 || status == 408 || status == 429
    case .offline, .untrusted: false
    }
  }
}
