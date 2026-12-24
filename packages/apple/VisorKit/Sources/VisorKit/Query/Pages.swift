import Foundation
import Observation

public struct PagedQuery<Page: Sendable>: Sendable {
  public let key: QueryKey
  public var fresh: Duration
  public var kept: Duration
  let read: @Sendable (VisorClient, String?) async throws -> Page
  let next: @Sendable (Page) -> String?
  let expired: @Sendable (VisorError) -> Bool

  public init(
    _ key: QueryKey, fresh: Duration? = nil, kept: Duration = .seconds(300),
    expired: @escaping @Sendable (VisorError) -> Bool = { _ in false },
    next: @escaping @Sendable (Page) -> String?, read: @escaping @Sendable (VisorClient, String?) async throws -> Page
  ) {
    self.key = key
    self.fresh = fresh ?? .standardFreshness
    self.kept = kept
    self.expired = expired
    self.next = next
    self.read = read
  }
}

@MainActor
@Observable
public final class Pages<Page: Sendable>: StoredQuery {
  public private(set) var pages: [Page] = []
  public private(set) var problem: String?
  public private(set) var fetching = false
  public private(set) var updated: Date?

  @ObservationIgnored let query: PagedQuery<Page>
  @ObservationIgnored private weak var store: QueryStore?
  @ObservationIgnored private(set) var lastUsed: Date
  @ObservationIgnored private var watchers = 0
  @ObservationIgnored private var invalid = false
  @ObservationIgnored private var generation = 0
  @ObservationIgnored private var running: Task<Void, Never>?
  @ObservationIgnored private var waiting = 0

  init(_ query: PagedQuery<Page>, store: QueryStore) {
    self.query = query
    self.store = store
    lastUsed = store.now()
  }

  public var loading: Bool { pages.isEmpty && problem == nil }
  public var ended: Bool { pages.last.map { query.next($0) == nil } ?? false }

  var key: QueryKey { query.key }
  var kept: Duration { query.kept }
  var watched: Bool { watchers > 0 }
  var unused: Bool { watchers == 0 && running == nil }

  public var stale: Bool {
    guard !invalid, let updated, let store else { return true }

    return store.now().timeIntervalSince(updated) >= query.fresh.seconds
  }

  public func watch() async {
    watchers += 1

    defer {
      watchers -= 1
      lastUsed = store?.now() ?? lastUsed
    }

    await load()

    while !Task.isCancelled {
      do { try await Task.sleep(for: .seconds(86_400)) } catch { return }
    }
  }

  public func load() async {
    if running != nil { return await wait() }

    await revalidate(force: pages.isEmpty)
  }

  public func more() async {
    if running != nil { return await wait() }

    guard !ended else { return }

    await read(after: pages.last.flatMap(query.next))
  }

  public func reload() async { await revalidate(force: true) }

  func revalidate(force: Bool) async {
    guard force || stale else { return }

    restart()
    await wait()
  }

  func invalidate() {
    invalid = true

    if running != nil {
      generation += 1
      running = nil
      fetching = false
    }

    if watched || waiting > 0 { restart() }
  }

  func set(_ pages: [Page]) {
    generation += 1
    running = nil
    fetching = false
    self.pages = pages
    updated = store?.now()
    problem = nil
    invalid = false
  }

  func snapshot() -> @MainActor () -> Void {
    let pages = pages
    let updated = updated

    return { [weak self] in
      guard let self else { return }

      generation += 1
      running = nil
      fetching = false
      self.pages = pages
      self.updated = updated
    }
  }

  func clear() {
    generation += 1
    running = nil
    pages = []
    updated = nil
    problem = nil
    fetching = false
  }

  func touch() { lastUsed = store?.now() ?? lastUsed }

  private func read(after cursor: String?) async {
    start(after: cursor)
    await wait()
  }

  private func restart() {
    generation += 1
    start(after: nil)
  }

  private func start(after cursor: String?) {
    let started = generation

    running = Task { await fetch(after: cursor, started) }
  }

  private func wait() async {
    waiting += 1
    defer { waiting -= 1 }

    while !Task.isCancelled, let running { await running.value }
  }

  private func fetch(after cursor: String?, _ started: Int) async {
    defer {
      if generation == started {
        fetching = false
        running = nil
      }
    }

    guard let store, let client = store.client else { return }

    fetching = true

    do {
      let page = try await store.reading(client) { try await query.read(client, cursor) }

      guard generation == started, store.client === client else { return }

      pages = cursor == nil ? [page] : pages + [page]
      problem = nil

      if cursor == nil {
        updated = store.now()
        invalid = false
      }
    } catch let error as VisorError where cursor != nil && query.expired(error) && generation == started {
      running = nil
      await revalidate(force: true)
    } catch {
      guard generation == started, let failure = VisorError.reaching(client.host, failed: error) else { return }

      problem = failure.message
    }
  }
}
