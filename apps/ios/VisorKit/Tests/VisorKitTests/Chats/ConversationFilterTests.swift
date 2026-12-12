import Foundation
import Testing

@testable import VisorKit

private struct FilterFixtures: Decodable {
  struct Project: Decodable {
    let path: String
    let name: String
  }

  struct Row: Decodable {
    struct Linked: Decodable {
      let key: String
      let summary: String
    }

    struct Stage: Decodable {
      let id: String
      let name: String
    }

    struct Pull: Decodable {
      let number: Int
      let url: String
    }

    let key: String
    let kind: String
    let source: String
    let status: String
    let stage: String
    let stages: [Stage]
    let origin: String?
    let repository: String?
    let pullRequest: Pull?
    let linkedTicket: Linked?
  }

  struct Case: Decodable {
    let chosen: [String]
    let keys: [String]
  }

  struct Menu: Decodable {
    struct Heading: Decodable {
      struct Choice: Decodable {
        let id: String
        let label: String
        let count: Int
      }

      let label: String
      let options: [Choice]
    }

    let counted: [String]
    let chosen: [String]
    let shows: Bool
    let sections: [Heading]
  }

  struct View: Decodable {
    let rows: [Row]
    let waiting: [String]
    let cases: [Case]
    let menus: [Menu]
  }

  let projects: [Project]
  let work: View
  let chats: View
}

private func ticket(_ row: FilterFixtures.Row) throws -> Ticket {
  try demoTicket([
    "key": row.key, "kind": row.kind, "source": row.source, "status": row.status, "stage": row.stage,
    "stages": row.stages.map { ["id": $0.id, "name": $0.name] }, "origin": row.origin ?? NSNull(),
    "repository": row.repository ?? NSNull(),
    "pullRequest": row.pullRequest.map { ["number": $0.number, "url": $0.url] } ?? NSNull(),
    "linkedTicket": row.linkedTicket.map { ["key": $0.key, "summary": $0.summary] } ?? NSNull(),
  ])
}

@Test(arguments: ["work", "chats"])
func filtersAsTheWebDoes(view: String) throws {
  let fixtures: FilterFixtures = try sharedFixture("packages/shared/src/chats/chat-filters.fixtures.json")
  let (set, filters) = view == "work" ? (fixtures.work, ConversationFilters.work) : (fixtures.chats, .chats)
  let names = Dictionary(uniqueKeysWithValues: fixtures.projects.map { ($0.path, $0.name) })
  let rows = try set.rows.map(ticket)
  let waiting = Set(set.waiting)
  let options = { (chosen: [String]) in filters.options(rows, chosen: Set(chosen)) { names[$0] } }
  let headings = Set(options([]).map(\.group))

  for item in set.cases {
    let kept = rows.filter { options(item.chosen).keeps($0, chosen: Set(item.chosen), waiting: waiting) }

    #expect(kept.map(\.key) == item.keys, "\(item.chosen)")
  }

  for menu in set.menus {
    let counted = rows.filter { menu.counted.contains($0.key) }
    let shown = options(menu.chosen).menu(counted, chosen: Set(menu.chosen), waiting: waiting)
    let expected = menu.sections.filter { headings.contains($0.label) }

    #expect(shown.map(\.label) == expected.map(\.label), "\(menu.chosen)")
    #expect(shown.map { $0.choices.map(\.id) } == expected.map { $0.options.map(\.id) }, "\(menu.chosen)")
    #expect(shown.map { $0.choices.map(\.label) } == expected.map { $0.options.map(\.label) }, "\(menu.chosen)")
    #expect(shown.map { $0.choices.map(\.count) } == expected.map { $0.options.map(\.count) }, "\(menu.chosen)")
    #expect(shown.showsMenu(chosen: Set(menu.chosen)) == menu.shows, "\(menu.counted) \(menu.chosen)")
  }
}

@Test func workOnThePhoneLeavesStatusToThePicker() {
  #expect(!ConversationFilters.work.options([], chosen: []) { _ in nil }.contains { $0.id == "attention" })
  #expect(ConversationFilters.chats.options([], chosen: []) { _ in nil }.contains { $0.id == "attention" })
}
