import Foundation
import Testing

@testable import VisorKit

private struct RunFoldCases: Decodable {
  struct Item: Decodable {
    let key: String
    let runOf: String?
    let archived: Bool?
  }

  struct Fold: Decodable {
    let name: String
    let items: [Item]
    let shown: Set<String>
    let folded: Set<String>
  }

  struct Unfold: Decodable {
    let name: String
    let chosen: Bool?
    let waiting: Bool
    let runs: [String]
    let open: String
    let unfolded: Bool
  }

  struct Mark: Decodable {
    let name: String
    let status: String
    let kind: String
    let state: String?
    let question: String?
    let mark: TicketStatus
  }

  let folds: [Fold]
  let unfolds: [Unfold]
  let marks: [Mark]
}

private func ticket(_ key: String, _ change: [String: Any?] = [:]) throws -> Ticket {
  let fields: [String: Any] = [
    "key": key, "source": "local", "kind": "chat", "summary": key, "description": "", "mode": "manual",
    "status": "waiting", "stage": "research", "stages": [Any](), "results": [Any](),
    "createdAt": "2026-11-12T08:00:00.000Z", "updatedAt": "2026-11-12T09:00:00.000Z",
  ].merging(change.compactMapValues(\.self)) { $1 }

  return try JSONDecoder().decode(Ticket.self, from: JSONSerialization.data(withJSONObject: fields))
}

@Test func runsFoldUnderTheirOrchestratorAsOnTheWeb() throws {
  let cases: RunFoldCases = try sharedFixture("packages/shared/src/workflow/run-fold.fixtures.json")

  for item in cases.folds {
    let chats = try item.items.map { chat in
      try ticket(
        chat.key,
        [
          "runOf": chat.runOf.map { ["key": $0] },
          "archivedAt": chat.archived == true ? "2026-11-12T10:00:00.000Z" : nil,
        ])
    }

    #expect(Dashboard(tickets: [], chats: chats).runsFolded(under: item.shown) == item.folded, "\(item.name)")
  }

  for item in cases.unfolds {
    let waiting = item.waiting ? [["key": "tests", "summary": "tests", "kind": "question"]] : nil
    let orchestrator = try ticket("loader", ["runsWaiting": waiting])
    let unfolds = orchestrator.unfoldsRuns(
      try item.runs.map { try ticket($0) }, chosen: item.chosen, open: item.open)

    #expect(unfolds == item.unfolded, "\(item.name)")
  }

  for item in cases.marks {
    let run = try ticket(
      "tests",
      [
        "status": item.status, "kind": item.kind, "question": item.question,
        "runOf": ["key": "loader"].merging(item.state.map { ["state": $0] } ?? [:]) { $1 },
      ])

    #expect(run.runMark.status == item.mark, "\(item.name)")
  }
}

@Test func anOrchestratorsOpenRunsComeOldestFirst() throws {
  let run = ["key": "loader"]
  let docs = try ticket("docs", ["runOf": run, "createdAt": "2026-11-12T10:00:00.000Z"])
  let tests = try ticket("tests", ["runOf": run, "createdAt": "2026-11-12T09:00:00.000Z"])
  let done = try ticket("done", ["runOf": run, "archivedAt": "2026-11-12T11:00:00.000Z"])
  let other = try ticket("other", ["runOf": ["key": "gone"]])
  var dashboard = Dashboard(tickets: [try ticket("loader")], chats: [docs, done, other, tests])

  #expect(dashboard.runs(of: "loader").map(\.key) == ["tests", "docs"])

  dashboard.chats = [docs, other]

  #expect(dashboard.runs(of: "loader").map(\.key) == ["docs"])
}

@Test func aSearchThatFindsARunListsItsOrchestratorOnce() throws {
  let loader = try ticket("loader")
  let tests = try ticket("tests", ["runOf": ["key": "loader"]])
  let docs = try ticket("docs", ["runOf": ["key": "loader"]])
  let lost = try ticket("lost", ["runOf": ["key": "gone"]])
  let dashboard = Dashboard(tickets: [], chats: [loader, tests, docs, lost])

  #expect(dashboard.withOrchestrators([tests, docs, loader, lost]).map(\.key) == ["loader", "lost"])
}
