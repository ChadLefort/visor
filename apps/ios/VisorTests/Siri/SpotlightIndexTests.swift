import Foundation
import Testing
import VisorKit

@testable import Visor

@MainActor
@Suite(.serialized)
struct SpotlightIndexTests {
  private let kept = IndexedFile(
    url: .temporaryDirectory.appending(path: "spotlight-\(UUID().uuidString).json"), build: "1")

  @Test func theFirstDashboardReplacesWhatSpotlightHad() async throws {
    let writer = Recorder()
    let index = SpotlightIndex(writer: writer, kept: kept)

    index.update(try dashboard())
    await index.work?.value

    #expect(
      await writer.writes == [
        .cleared("ConversationEntity"), .cleared("PullRequestEntity"), .cleared("TodoEntity"),
        .indexed("ConversationEntity", ["chat-1: Draft the changelog", "TEST-428: Fix the login redirect loop"]),
        .indexed("PullRequestEntity", ["aperture/test-chambers#132: Fix the login redirect loop"]),
        .indexed("TodoEntity", ["todo-1: Review the release notes"]),
      ])
  }

  @Test func aChangedChatSendsOnlyWhatChanged() async throws {
    let writer = Recorder()
    let index = SpotlightIndex(writer: writer, kept: kept)

    index.update(try dashboard())
    index.update(try dashboard())
    index.update(try dashboard("Fix the login loop", withChat: false))
    await index.work?.value

    #expect(
      await writer.writes.suffix(3) == [
        .indexed("ConversationEntity", ["TEST-428: Fix the login loop"]),
        .deleted("ConversationEntity", ["chat-1"]),
        .indexed("PullRequestEntity", ["aperture/test-chambers#132: Fix the login loop"]),
      ])
    #expect(await writer.writes.count == 9, "An unchanged dashboard wrote again")
  }

  @Test func theNextLaunchSendsOnlyWhatChangedSince() async throws {
    let first = SpotlightIndex(writer: Recorder(), kept: kept)

    first.update(try dashboard())
    await first.work?.value

    let writer = Recorder()
    let second = SpotlightIndex(writer: writer, kept: kept)

    second.update(try dashboard())
    await second.work?.value
    #expect(await writer.writes.isEmpty)

    let third = SpotlightIndex(writer: writer, kept: kept)

    third.update(try dashboard(withChat: false))
    await third.work?.value
    #expect(await writer.writes == [.deleted("ConversationEntity", ["chat-1"])])
  }

  @Test func anotherBuildIndexesEverythingAgain() async throws {
    let first = SpotlightIndex(writer: Recorder(), kept: kept)

    first.update(try dashboard())
    await first.work?.value

    let writer = Recorder()
    let updated = SpotlightIndex(writer: writer, kept: IndexedFile(url: kept.url, build: "2"))

    updated.update(try dashboard())
    await updated.work?.value
    #expect(await writer.writes.count == 6)
  }

  @Test func signingOutEmptiesTheIndex() async throws {
    let writer = Recorder()
    let index = SpotlightIndex(writer: writer, kept: kept)

    index.update(try dashboard())
    index.clear()
    await index.work?.value

    #expect(
      await writer.writes.suffix(3) == [
        .cleared("ConversationEntity"), .cleared("PullRequestEntity"), .cleared("TodoEntity"),
      ])
    #expect(!FileManager.default.fileExists(atPath: kept.url.path()))
  }

  @Test func aFailedWriteStartsTheIndexOver() async throws {
    let writer = Recorder(failing: 1)
    let index = SpotlightIndex(writer: writer, kept: kept)

    index.update(try dashboard())
    await index.work?.value
    #expect(await writer.writes.isEmpty)

    index.update(try dashboard())
    await index.work?.value

    #expect(await writer.writes.first == .cleared("ConversationEntity"))
    #expect(await writer.writes.count == 6)
  }

  private func dashboard(_ title: String = "Fix the login redirect loop", withChat: Bool = true) throws -> Dashboard {
    let ticket = """
      {"key":"TEST-428","source":"jira","kind":"coding","summary":"\(title)","description":"","mode":"manual",
       "status":"approval","stage":"branch","stages":[{"id":"branch","name":"Branch"}],"results":[],
       "createdAt":"2026-11-20T10:00:00.000Z","updatedAt":"2026-11-20T10:00:00.000Z",
       "pullRequests":[{"number":132,"url":"https://github.com/aperture/test-chambers/pull/132"}]}
      """
    let archived = """
      {"key":"TEST-401","source":"jira","kind":"coding","summary":"Old work","description":"","mode":"auto",
       "status":"completed","stage":"done","stages":[],"results":[],"archivedAt":"2026-11-19T10:00:00.000Z",
       "createdAt":"2026-11-19T10:00:00.000Z","updatedAt":"2026-11-19T10:00:00.000Z"}
      """
    let chat = """
      {"key":"chat-1","source":"local","kind":"chat","summary":"Draft the changelog","description":"","mode":"auto",
       "status":"waiting","stage":"chat","stages":[],"results":[],
       "createdAt":"2026-11-21T10:00:00.000Z","updatedAt":"2026-11-21T10:00:00.000Z"}
      """
    let todos = """
      [{"id":"todo-1","title":"Review the release notes","notes":"","revision":1,
        "createdAt":"2026-11-20T10:00:00.000Z","updatedAt":"2026-11-20T10:00:00.000Z"},
       {"id":"todo-2","title":"Already done","notes":"","revision":1,"completedAt":"2026-11-20T11:00:00.000Z",
        "createdAt":"2026-11-20T10:00:00.000Z","updatedAt":"2026-11-20T11:00:00.000Z"}]
      """
    let json = """
      {"tickets":[\(ticket),\(archived)],"chats":[\(withChat ? chat : "")],"archivedCount":1,"todos":\(todos)}
      """

    return try JSONDecoder().decode(Dashboard.self, from: Data(json.utf8))
  }
}

private actor Recorder: SearchIndexWriter {
  enum Write: Equatable {
    case indexed(String, [String])
    case deleted(String, [String])
    case cleared(String)
  }

  private(set) var writes: [Write] = []
  private var failing: Int

  init(failing: Int = 0) { self.failing = failing }

  func index<Entity: SearchEntity>(_ entities: [Entity]) async throws {
    try fail()
    writes.append(.indexed("\(Entity.self)", entities.map { "\($0.id): \($0.title)" }))
  }

  func delete<Entity: SearchEntity>(_ ids: [String], of type: Entity.Type) async throws {
    try fail()
    writes.append(.deleted("\(type)", ids))
  }

  func deleteAll<Entity: SearchEntity>(of type: Entity.Type) async throws {
    try fail()
    writes.append(.cleared("\(type)"))
  }

  private func fail() throws {
    guard failing > 0 else { return }

    failing -= 1
    throw CocoaError(.featureUnsupported)
  }
}
