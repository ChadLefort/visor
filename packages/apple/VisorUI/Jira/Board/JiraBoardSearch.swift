import Foundation
import Observation
import VisorKit

@Observable
final class JiraBoardSearch {
  let list = Resource<JiraBoardList>()
  private(set) var found = Resource<[JiraBoardSummary]>()
  var query = ""
  private(set) var busy = false
  private(set) var failed: [String] = []

  var typed: String { query.trimmingCharacters(in: .whitespaces) }

  var searches: Bool { list.value?.complete == false && !typed.isEmpty }

  var shown: [JiraBoardSummary] {
    ((searches ? found.value : list.value?.boards) ?? []).filter { $0.matches(typed) }
  }

  func opened(_ saved: JiraBoards?) -> [JiraBoardSummary] {
    let ids = Set(saved?.boards.compactMap(\.id) ?? [])

    return typed.isEmpty ? (list.value?.boards ?? []).filter { ids.contains($0.id) } : []
  }

  func load(_ app: AppModel) async {
    await list.load(app.client) { _ in try await app.queries.fetch(JiraService.boardList) }
  }

  func search(_ app: AppModel) async {
    guard searches else { return }

    if shown.isEmpty { found = Resource() }

    await found.load(after: LinkSearch.pause, app.client) { _ in
      try await app.queries.fetch(JiraService.searchBoards(self.typed))
    }
  }

  func open(_ board: JiraBoardSummary, _ app: AppModel) async -> Bool {
    busy = true

    defer { busy = false }

    return await app.attempt("Couldn't open \(board.name)", JiraService.openBoard(board.id)) != nil
  }

  func makeDefault(_ board: JiraBoardSummary, _ app: AppModel, changed: () async -> Void) async {
    busy = true

    defer { busy = false }

    let made: Void? = await app.attempt("Couldn't make \(board.name) the default", JiraService.defaultBoard(board.id))

    if made != nil { await changed() }
  }

  func refresh(_ app: AppModel, changed: () async -> Void) async {
    busy = true

    defer { busy = false }

    guard let listed = await app.attempt("Couldn't refresh the boards", JiraService.refreshBoards) else { return }

    list.set(listed)
    failed = listed.failed ?? []
    await changed()
  }
}
