import Foundation
import Observation
import Synchronization
import Testing

@testable import VisorKit

private final class Clock: Sendable {
  private let moment = Mutex(Date(timeIntervalSince1970: 1_800_000_000))

  var now: Date { moment.withLock { $0 } }

  func pass(_ seconds: Double) { moment.withLock { $0 += seconds } }
}

private actor Reads {
  private(set) var count = 0
  private var held: [CheckedContinuation<Void, Never>] = []
  private var holding = false

  func hold() { holding = true }

  func release() {
    holding = false
    for waiting in held { waiting.resume() }
    held = []
  }

  func read(_ answer: Int) async -> Int {
    count += 1

    if holding { await withCheckedContinuation { held.append($0) } }

    return answer + count
  }
}

private struct TimedOut: Error {}

@MainActor
private func until(_ done: () async -> Bool) async throws {
  for _ in 0..<100_000 {
    if await done() { return }

    await Task.yield()
  }

  throw TimedOut()
}

@MainActor
private func store(_ clock: Clock, disk: QueryDisk? = nil) -> QueryStore {
  QueryStore(
    client: VisorClient(server: Server(origin: URL(string: "https://glados.aperture.example")!), cookie: nil),
    disk: disk, now: { clock.now })
}

private func saved(in folder: URL) -> Int {
  ((try? FileManager.default.subpathsOfDirectory(atPath: folder.path())) ?? []).filter { $0.hasSuffix(".json") }.count
}

private func counted(_ key: QueryKey, _ reads: Reads, fresh: Duration = .seconds(30)) -> Query<Int> {
  Query(key, fresh: fresh) { _ in await reads.read(0) }
}

@MainActor
@Test func aFreshAnswerIsShownWithoutReadingAgainAndAStaleOneIsReadAgain() async throws {
  let clock = Clock()
  let reads = Reads()
  let queries = store(clock)
  let query = counted(QueryKey("todos"), reads)

  #expect(try await queries.fetch(query) == 1)

  clock.pass(10)
  #expect(try await queries.fetch(query) == 1)
  #expect(await reads.count == 1)

  clock.pass(30)
  #expect(queries[query].value == 1 && queries[query].stale)
  #expect(try await queries.fetch(query) == 2)
}

@MainActor
@Test func aKnownAnswerIsUsedAsItIsAndAMissingOneIsWaitedFor() async throws {
  let clock = Clock()
  let reads = Reads()
  let queries = store(clock)
  let query = counted(QueryKey("runs-in"), reads)

  await reads.hold()

  async let answer = queries.known(query)

  try await until { await reads.count > 0 }
  #expect(queries[query].value == nil)

  await reads.release()
  #expect(try await answer == 1)

  clock.pass(60)
  #expect(try await queries.known(query) == 1)
  #expect(await reads.count == 1)
}

@MainActor
@Test func screensAskingForTheSameKeyAtOnceShareOneRead() async throws {
  let reads = Reads()
  let queries = store(Clock())
  let query = counted(QueryKey("settings"), reads)

  await reads.hold()

  async let first = queries.fetch(query)
  async let second = queries.fetch(query)

  try await until { await reads.count > 0 }

  await reads.release()

  #expect(try await [first, second] == [1, 1])
  #expect(await reads.count == 1)
}

@MainActor
@Test func invalidatingAKeyMakesEveryKeyUnderItStaleAndNoOther() async throws {
  let reads = Reads()
  let queries = store(Clock())
  let board = counted(QueryKey("jira", "board", "7"), reads)
  let issue = counted(QueryKey("jira", "issue", "AP-1"), reads)
  let pulls = counted(QueryKey("github", "pulls"), reads)

  for query in [board, issue, pulls] { _ = try await queries.fetch(query) }

  queries.invalidate(QueryKey("jira"))

  #expect(queries[board].stale && queries[issue].stale)
  #expect(!queries[pulls].stale)
}

@MainActor
@Test func aWatchedQueryReadsAgainWhenInvalidated() async throws {
  let reads = Reads()
  let queries = store(Clock())
  let query = counted(QueryKey("calendar", "events"), reads)
  let cell = queries[query]
  let watching = Task { await cell.watch() }

  try await until { cell.value != nil }

  queries.invalidate(QueryKey("calendar"))

  try await until { cell.value != 1 }

  #expect(cell.value == 2)
  watching.cancel()
}

@MainActor
@Test func aPageNobodySeesKeepsItsAnswerAndReadsAgainOnceItIsSeen() async throws {
  let reads = Reads()
  let query = Query<Int>(QueryKey("servers", "1h"), every: .milliseconds(1)) { _ in await reads.read(0) }
  let queries = store(Clock())
  let cell = queries[query]
  let (seen, show) = AsyncStream.makeStream(of: Void.self)
  var due = false
  let watching = Task {
    await cell.watch {
      due = true
      for await _ in seen { return }
    }
  }

  try await until { due }

  #expect(cell.value == 1)

  show.yield()

  try await until { cell.value != 1 }

  watching.cancel()
}

private func savedCount(_ key: QueryKey, _ reads: Reads) -> Query<Int> {
  Query(
    key, fresh: .seconds(30), kept: .seconds(300), every: nil,
    read: { _, _ in
      let value = await reads.read(41)

      return .init(value: value, version: .init(tag: nil, data: Data("\(value)".utf8)), saved: true)
    },
    restore: { Int(String(decoding: $0, as: UTF8.self)) ?? -1 })
}

@MainActor
@Test func aSavedAnswerIsShownByTheNextLaunchBeforeTheNetworkAnswers() async throws {
  let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
  let reads = Reads()
  let query = savedCount(QueryKey("usage", "30d"), reads)
  let first = store(Clock(), disk: QueryDisk(folder: folder))

  #expect(try await first.fetch(query) == 42)
  await first.signedIn(as: "chell")

  try await until { saved(in: folder) == 1 }

  let relaunched = store(Clock(), disk: QueryDisk(folder: folder))
  let cell = relaunched[query]

  await reads.hold()

  let watching = Task { await cell.watch() }

  try await until { cell.value != nil }

  #expect(cell.value == 42)
  await reads.release()

  try await until { cell.value != 42 }

  #expect(cell.value == 43)
  watching.cancel()

  relaunched.clear(QueryKey("usage"))
  #expect(cell.value == nil)
  try await until { saved(in: folder) == 0 }

  let other = savedCount(QueryKey("todos"), reads)

  _ = try await relaunched.fetch(query)
  _ = try await relaunched.fetch(other)
  try await until { saved(in: folder) == 2 }

  store(Clock(), disk: QueryDisk(folder: folder)).clear(QueryKey("usage"))
  try await until { saved(in: folder) == 1 }

  try? FileManager.default.removeItem(at: folder)
}

@MainActor
@Test func aFailedWriteUndoesItsOptimisticEditAndStillRereads() async throws {
  let reads = Reads()
  let queries = store(Clock())
  let query = counted(QueryKey("todos"), reads)

  _ = try await queries.fetch(query)

  let failing = Mutation<Void> { _ in throw VisorError(status: 409, message: "Turret in the way") }
    .editing { $0.set(query, 99) }
    .invalidating(QueryKey("todos"))

  await #expect(throws: VisorError.self) { try await queries.mutate(failing) }
  #expect(queries[query].value == 1 && queries[query].stale)

  let passing = Mutation<Void> { _ in }.editing { $0.set(query, 7) }

  try await queries.mutate(passing)
  #expect(queries[query].value == 7)
}

@MainActor
@Test func anAnswerVisorSaysIsUnchangedKeepsWhatIsShownAndCountsAsFresh() async throws {
  let clock = Clock()
  let reads = Reads()
  let query = Query<Int>(
    QueryKey("servers", "1h"), fresh: .seconds(15), kept: .seconds(300), every: nil,
    read: { _, last in
      _ = await reads.read(0)

      return last == nil
        ? .init(value: 5, version: .init(tag: "W/\"a\"", data: Data("5".utf8)), saved: false)
        : .init(value: nil, version: last, saved: false)
    },
    restore: nil)
  let queries = store(clock)

  #expect(try await queries.fetch(query) == 5)

  clock.pass(20)
  #expect(queries[query].stale)

  let drawnAgain = Mutex(false)

  withObservationTracking {
    _ = queries[query].value
  } onChange: {
    drawnAgain.withLock { $0 = true }
  }

  #expect(try await queries.fetch(query) == 5)
  #expect(!queries[query].stale && queries[query].value == 5)
  #expect(await reads.count == 2)
  #expect(!drawnAgain.withLock { $0 })
}

@MainActor
@Test func aHeldAnswerStaysTheStoresOwnWhileItKeepsBeingRead() async throws {
  let clock = Clock()
  let reads = Reads()
  let queries = store(clock)
  let settings = counted(QueryKey("settings"), reads)

  _ = try await queries.fetch(settings)

  let held = queries[settings]

  for _ in 0..<4 {
    clock.pass(100)
    _ = queries[settings]
    _ = queries[counted(QueryKey("other", UUID().uuidString), reads)]
  }

  queries.set(settings, 9)
  #expect(held.value == 9)
}

@MainActor
@Test func answersSavedForOneOwnerAreWipedWhenAnotherSignsIn() async throws {
  let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
  let reads = Reads()
  let query = Query<Int>(
    QueryKey("todos"), fresh: .seconds(30), kept: .seconds(300), every: nil,
    read: { _, _ in
      let value = await reads.read(0)

      return .init(value: value, version: .init(tag: nil, data: Data("\(value)".utf8)), saved: true)
    },
    restore: { Int(String(decoding: $0, as: UTF8.self)) ?? -1 })
  let chell = store(Clock(), disk: QueryDisk(folder: folder))

  await chell.signedIn(as: "chell")
  _ = try await chell.fetch(query)
  try await until { saved(in: folder) == 1 }

  let relaunched = store(Clock(), disk: QueryDisk(folder: folder))

  #expect(await relaunched[query].kept() == 1)

  await relaunched.signedIn(as: "wheatley")

  #expect(relaunched[query].value == nil)
  #expect(saved(in: folder) == 0)
  try? FileManager.default.removeItem(at: folder)
}

@MainActor
@Test func aReadUnderWayWhenAnotherOwnerSignsInIsAskedAgain() async throws {
  let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
  let reads = Reads()
  let queries = store(Clock(), disk: QueryDisk(folder: folder))
  let cell = queries[counted(QueryKey("todos"), reads)]

  await queries.signedIn(as: "chell")
  await reads.hold()

  let watching = Task { await cell.watch() }

  try await until { await reads.count == 1 }
  await queries.signedIn(as: "wheatley")
  await reads.release()
  try await until { cell.value != nil }

  #expect(cell.value == 2)
  watching.cancel()
  try? FileManager.default.removeItem(at: folder)
}

@MainActor
@Test func aReadUnderWayWhenTheClientIsReplacedIsAskedAgain() async throws {
  let reads = Reads()
  let queries = store(Clock())
  let cell = queries[counted(QueryKey("calendar", "calendars"), reads)]

  await reads.hold()

  let watching = Task { await cell.watch() }

  try await until { await reads.count == 1 }
  queries.use(VisorClient(server: Server(origin: URL(string: "https://glados.aperture.example")!), cookie: nil))
  await reads.release()
  try await until { cell.value != nil }

  #expect(cell.value == 2)
  watching.cancel()
}

@MainActor
@Test func aReadNobodyWatchesIsAskedAgainWhenItsAnswerIsDropped() async throws {
  let reads = Reads()
  let queries = store(Clock())
  let cell = queries[counted(QueryKey("calendar", "sources"), reads)]

  await reads.hold()

  let loading = Task { await cell.load() }

  try await until { await reads.count == 1 }
  queries.use(VisorClient(server: Server(origin: URL(string: "https://glados.aperture.example")!), cookie: nil))
  await reads.release()
  await loading.value

  #expect(cell.value == 2)
}

@MainActor
@Test func anActionStartedWhileTheClientIsReplacedGetsTheNewClientsAnswer() async throws {
  let reads = Reads()
  let queries = store(Clock())
  let query = counted(QueryKey("todos"), reads)

  await reads.hold()

  let fetching = Task { try await queries.fetch(query) }

  try await until { await reads.count == 1 }
  queries.use(VisorClient(server: Server(origin: URL(string: "https://glados.aperture.example")!), cookie: nil))
  await reads.release()

  #expect(try await fetching.value == 2)
}

@MainActor
@Test func aReadItsLastCallerGaveUpIsNotJoinedByTheNextOne() async throws {
  let reads = Reads()
  let queries = store(Clock())
  let cell = queries[counted(QueryKey("servers", "1h"), reads)]

  await reads.hold()

  let left = Task { await cell.load() }

  try await until { await reads.count == 1 }
  left.cancel()
  try await until { !cell.fetching }

  let next = Task { await cell.load() }

  try await until { await reads.count == 2 }
  await reads.release()
  await next.value

  #expect(cell.value == 2)
}

@MainActor
@Test func aListReadWhileTheClientIsReplacedIsAskedAgain() async throws {
  let reads = Reads()
  let queries = store(Clock())
  let query = PagedQuery<Int>(QueryKey("git", "history"), next: { _ in nil }, read: { _, _ in await reads.read(0) })

  await reads.hold()

  let loading = Task { await queries[query].load() }

  try await until { await reads.count == 1 }
  queries.use(VisorClient(server: Server(origin: URL(string: "https://glados.aperture.example")!), cookie: nil))
  await reads.release()
  await loading.value

  #expect(queries[query].pages == [2])
}

private actor Commits {
  private(set) var reads: [String?] = []
  private var expire = false

  func expireNext() { expire = true }

  func page(after cursor: String?) throws -> (rows: [Int], next: String?) {
    reads.append(cursor)

    if expire, cursor != nil {
      expire = false

      throw VisorError(status: 409, message: "The refs moved.")
    }

    let start = Int(cursor ?? "0") ?? 0

    return (Array(start..<start + 2), start + 2 < 6 ? String(start + 2) : nil)
  }
}

private nonisolated struct CommitPage: Sendable {
  let rows: [Int]
  let next: String?
}

private func history(_ commits: Commits) -> PagedQuery<CommitPage> {
  PagedQuery(
    QueryKey("git", "history"), fresh: .seconds(30), expired: { $0.status == 409 }, next: \.next,
    read: { _, cursor in
      let page = try await commits.page(after: cursor)

      return CommitPage(rows: page.rows, next: page.next)
    })
}

@MainActor
@Test func morePagesAppendUntilTheLastAndAnotherScreenSeesThemAll() async throws {
  let commits = Commits()
  let queries = store(Clock())
  let pages = queries[history(commits)]

  await pages.load()
  await pages.more()
  await pages.more()
  await pages.more()

  #expect(pages.pages.flatMap(\.rows) == [0, 1, 2, 3, 4, 5])
  #expect(pages.ended)
  #expect(await commits.reads == [nil, "2", "4"])

  await queries[history(commits)].load()
  #expect(await commits.reads.count == 3)
}

@MainActor
@Test func anExpiredCursorStartsTheListAgainFromTheTop() async throws {
  let commits = Commits()
  let queries = store(Clock())
  let pages = queries[history(commits)]

  await pages.load()
  await commits.expireNext()
  await pages.more()

  #expect(pages.pages.flatMap(\.rows) == [0, 1])
  #expect(pages.problem == nil)
  #expect(await commits.reads == [nil, "2", nil])
}

@MainActor
@Test func aRestoredDiskCopyNeverOverwritesNewerStreamState() async throws {
  let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
  defer { try? FileManager.default.removeItem(at: folder) }

  let restores = Mutex(0)
  let query = Query<Int>(
    QueryKey("needs"), fresh: .seconds(30), kept: .seconds(300), every: nil,
    read: { _, _ in .init(value: 1, version: .init(tag: nil, data: Data("1".utf8)), saved: true) },
    restore: { data in
      restores.withLock { $0 += 1 }

      return Int(String(decoding: data, as: UTF8.self)) ?? -1
    })

  let first = store(Clock(), disk: QueryDisk(folder: folder))

  await first.signedIn(as: "chell")
  _ = try await first.fetch(query)
  try await until { saved(in: folder) == 1 }

  let race = store(Clock(), disk: QueryDisk(folder: folder))
  let raceCell = race[query]
  let holding = Task { await raceCell.hold() }

  await Task.yield()
  race.set(query, 2, saving: Data("2".utf8))
  try await until { restores.withLock { $0 } >= 1 }
  await Task.yield()
  #expect(raceCell.value == 2)
  holding.cancel()
}

@MainActor
@Test func streamStateReplacesARestoredDiskCopy() async throws {
  let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
  defer { try? FileManager.default.removeItem(at: folder) }

  let query = Query<Int>(
    QueryKey("needs"), fresh: .seconds(30), kept: .seconds(300), every: nil,
    read: { _, _ in .init(value: 1, version: .init(tag: nil, data: Data("1".utf8)), saved: true) },
    restore: { Int(String(decoding: $0, as: UTF8.self)) ?? -1 })

  let first = store(Clock(), disk: QueryDisk(folder: folder))

  await first.signedIn(as: "chell")
  _ = try await first.fetch(query)
  try await until { saved(in: folder) == 1 }

  let after = store(Clock(), disk: QueryDisk(folder: folder))
  let afterCell = after[query]
  let afterHold = Task { await afterCell.hold() }

  try await until { afterCell.value == 1 }
  after.set(query, 3, saving: Data("3".utf8))
  #expect(afterCell.value == 3)
  afterHold.cancel()
}

@MainActor
@Test func failedMutationRollsBackPagedQueryOptimisticUpdate() async throws {
  let commits = Commits()
  let queries = store(Clock())
  let query = history(commits)
  let pages = queries[query]

  await pages.load()
  await pages.more()
  #expect(pages.pages.flatMap(\.rows) == [0, 1, 2, 3])

  let mutation = Mutation<Void> { _ in
    throw VisorError(status: 500, message: "Server failed.")
  }.editing { store in
    store.update(query) { pages in
      pages = pages.map { CommitPage(rows: $0.rows.filter { $0 != 2 }, next: $0.next) }
    }
    #expect(store[query].pages.flatMap(\.rows) == [0, 1, 3])
  }

  await #expect(throws: VisorError.self) { try await queries.mutate(mutation) }
  #expect(pages.pages.flatMap(\.rows) == [0, 1, 2, 3])
}

@MainActor
@Test func whatAStreamKeepsCurrentIsntReadAgainOnComingBack() throws {
  let clock = Clock()
  let queries = store(clock)

  queries.set(ChatsService.dashboard, try fixture("dashboard.json"))
  queries.set(NeedsService.needs, try fixture("needs.json"))
  clock.pass(60)

  #expect(!queries[ChatsService.dashboard].stale)
  #expect(!queries[NeedsService.needs].stale)
}

@MainActor
@Test func archivedPagesDeduplicateAndPrefetchNearEnd() async throws {
  let tickets = try (0..<15).map { try demoTicket(["key": "ARCH-\($0)"]) }
  let query = PagedQuery<ArchivedPage>(QueryKey("chats", "archived", "pages", "test"), next: \.next) { _, cursor in
    if cursor == nil {
      return ArchivedPage(items: Array(tickets[0..<12]), total: 15, next: "page-2")
    }

    return ArchivedPage(items: Array(tickets[10..<15]), total: 15, next: nil)
  }
  let queries = store(Clock())
  let pages = queries[query]

  await pages.load()

  let firstItems = pages.items

  #expect(firstItems.count == 12)
  #expect(pages.total == 15)
  #expect(!pages.shouldLoadMore(at: firstItems[0], in: firstItems))
  #expect(pages.shouldLoadMore(at: firstItems[11], in: firstItems))

  await pages.more()

  let allItems = pages.items

  #expect(allItems.map(\.key) == tickets.map(\.key))
  #expect(pages.ended)
  #expect(!pages.shouldLoadMore(at: allItems[14], in: allItems))
}
