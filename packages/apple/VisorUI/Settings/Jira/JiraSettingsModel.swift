import Foundation
import Observation
import VisorKit

@Observable
final class JiraSettingsModel {
  let store: SettingsStore
  var pickedBoardId: Int?
  var actionError: String?
  private(set) var switchingBoard = false
  private(set) var refreshingBoards = false
  private(set) var saving = false
  private(set) var savedBanner = false
  private(set) var refreshFailed: [String]?

  init(store: SettingsStore) { self.store = store }

  var busy: Bool { saving || switchingBoard || refreshingBoards }

  var defaultBoard: JiraBoard? {
    try? store.value(.jiraBoard)?.decode(JiraBoard.self)
  }

  var otherBoards: [JiraBoard] {
    (try? store.value(.jiraBoards)?.decode([JiraBoard].self)) ?? []
  }

  var validationProblem: String? {
    guard let defaultBoard else { return nil }

    let boards = [defaultBoard] + otherBoards

    return boards.contains(where: { !$0.hasShownStatus }) ? "Show at least one status on the board." : nil
  }

  var projectLinks: [String: [String]] {
    (store.value(.jiraProjects)?.object ?? [:]).mapValues { $0.array?.compactMap(\.string) ?? [] }
  }

  var keyWorkflows: [String: String] {
    (store.value(.jiraWorkflows)?.object ?? [:]).compactMapValues(\.string)
  }

  func mappedBoard(defaultBoard: JiraBoard) -> (board: JiraBoard, isDefault: Bool) {
    guard let pickedBoardId, pickedBoardId != defaultBoard.id,
      let matched = otherBoards.first(where: { $0.id == pickedBoardId })
    else { return (defaultBoard, true) }

    return (matched, false)
  }

  func linkedKeys(defaultBoard: JiraBoard) -> [String] {
    JiraBoard.linkedProjectKeys(in: [defaultBoard] + otherBoards)
  }

  func stageLinks(_ next: [String: [String]]) {
    stage(.jiraProjects, next.mapValues { .array($0.map(JSONValue.string)) })
  }

  func stageWorkflows(_ next: [String: String]) {
    stage(.jiraWorkflows, next.mapValues(JSONValue.string))
  }

  private func stage(_ key: SettingKey, _ next: [String: JSONValue]) {
    savedBanner = false
    let emptySaved = store.saved[key.rawValue]?.object?.isEmpty == true

    store.stage(key, next.isEmpty && !emptySaved ? .null : .object(next))
  }

  func stageBoard(_ board: JiraBoard, isDefault: Bool) {
    savedBanner = false

    if isDefault {
      store.stage(.jiraBoard, board.jsonValue)
    } else {
      let updated = otherBoards.map { $0.id == board.id ? board : $0 }

      store.stage(.jiraBoards, .array(updated.map(\.jsonValue)))
    }
  }

  func discard() {
    savedBanner = false
    store.discard()
  }

  func save(_ queries: QueryStore) async {
    guard !saving, validationProblem == nil, !store.pending.isEmpty else { return }

    saving = true
    savedBanner = false
    defer { saving = false }
    await store.save(queries)

    if store.failure == nil, store.pending.isEmpty { savedBanner = true }
  }

  func selectDefaultBoard(_ id: Int, _ queries: QueryStore) {
    Task {
      switchingBoard = true
      actionError = nil
      savedBanner = false
      defer { switchingBoard = false }

      do {
        try await queries.mutate(JiraService.defaultBoard(id))
        await queries[SettingsService.snapshot].refresh()
        if pickedBoardId == id { pickedBoardId = nil }
      } catch {
        actionError = "Couldn't change the default board: \(error.localizedDescription)"
      }
    }
  }

  func refreshBoards(_ queries: QueryStore) {
    Task {
      refreshingBoards = true
      refreshFailed = nil
      actionError = nil
      defer { refreshingBoards = false }

      do {
        let listed = try await queries.mutate(JiraService.refreshBoards)
        refreshFailed = listed.failed
        await queries[SettingsService.snapshot].refresh()
      } catch {
        actionError = "Couldn't refresh the boards: \(error.localizedDescription)"
      }
    }
  }
}

extension QueryStore {
  func readJiraBoards(_ read: @MainActor (Cached<JiraBoardList>) async -> Void) async {
    let connection = self[JiraService.connection]

    await connection.load()

    if connection.value?.connected == true { await read(self[JiraService.boardList]) }
  }
}
