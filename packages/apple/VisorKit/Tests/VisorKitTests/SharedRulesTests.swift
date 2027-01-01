import Foundation
import Testing

@testable import VisorKit

private struct UploadCases: Decodable {
  struct Size: Decodable {
    let bytes: Double
    let text: String
  }

  struct List: Decodable {
    let name: String
    let text: String
    let files: [UploadedFile]
    let message: String
  }

  struct Listed: Decodable, Equatable {
    let id: String
    let name: String
    let size: String
    let path: String
  }

  struct Read: Decodable {
    let name: String
    let message: String
    let text: String
    let files: [Listed]
  }

  let sizes: [Size]
  let lists: [List]
  let reads: [Read]
}

@Test func listsUploadsLikeTypeScript() throws {
  let cases = try sharedFixture("packages/shared/src/composer/uploads.fixtures.json", as: UploadCases.self)

  try #require(!cases.sizes.isEmpty && !cases.lists.isEmpty && !cases.reads.isEmpty)

  for item in cases.sizes { #expect(UploadedFile.formatSize(item.bytes) == item.text, "\(item.bytes) bytes") }

  for item in cases.lists { #expect(UploadedFile.withFiles(item.text, item.files) == item.message, "\(item.name)") }

  for item in cases.reads {
    let read = UploadedFile.messageFiles(item.message)
    let files = read.files.map { UploadCases.Listed(id: $0.id, name: $0.name, size: $0.size, path: $0.path) }

    #expect(read.text == item.text, "\(item.name)")
    #expect(files == item.files, "\(item.name)")
  }
}

private struct TodoCase: Decodable {
  struct Groups: Decodable, Equatable {
    struct Day: Decodable, Equatable {
      let date: String
      let ids: [String]
    }

    let today: [String]
    let upcoming: [Day]
    let someday: [String]
    let completed: [String]
  }

  let name: String
  let timeZone: String
  let now: String
  let todos: [OwnerTodo]
  let groups: Groups
}

@Test func groupsTodosLikeTypeScript() throws {
  let cases = try sharedFixture("packages/shared/src/todos/todo-groups.fixtures.json", as: [TodoCase].self)

  try #require(!cases.isEmpty)

  for item in cases {
    var calendar = Calendar(identifier: .gregorian)

    calendar.timeZone = try #require(TimeZone(identifier: item.timeZone))

    let groups = TodoGroups(item.todos, now: try #require(ISO8601.date(item.now)), calendar: calendar)
    let day = Date.ISO8601FormatStyle(timeZone: calendar.timeZone).year().month().day()
    let grouped = TodoCase.Groups(
      today: groups.today.map(\.id),
      upcoming: groups.upcoming.map { .init(date: $0.day.formatted(day), ids: $0.todos.map(\.id)) },
      someday: groups.someday.map(\.id), completed: groups.completed.map(\.id))

    #expect(grouped == item.groups, "\(item.name)")
  }
}

private struct HomeCases: Decodable {
  struct Placed: Decodable, Equatable {
    let id: String
    let x: Int
    let y: Int
    let w: Int
    let h: Int
  }

  struct Place: Decodable {
    let name: String
    let cards: [JSONValue]
    let placed: [Placed]
  }

  struct Move: Decodable {
    let name: String
    let cards: [JSONValue]
    let id: String
    let to: Int
    let placed: [Placed]
  }

  struct Presets: Decodable {
    struct Size: Decodable, Equatable {
      let w: Int
      let h: Int
    }

    let kind: String
    let shows: String?
    let sizes: [String: Size]
  }

  struct Shown: Decodable {
    let name: String
    let off: [String]
    let cards: [JSONValue]
    let placed: [Placed]
  }

  struct Folded: Decodable {
    let name: String
    let quiet: Set<String>
    let cards: [JSONValue]
    let placed: [Placed]
  }

  let places: [Place]
  let moves: [Move]
  let presets: [Presets]
  let shown: [Shown]
  let folded: [Folded]

  static func placed(_ cards: [HomeCard]) -> [Placed] {
    cards.compactMap { card in card.box.map { Placed(id: card.id, x: $0.x, y: $0.y, w: $0.w, h: $0.h) } }
  }
}

@Test func laysOutHomeLikeTypeScript() throws {
  let cases = try sharedFixture("packages/shared/src/home/home-grid.fixtures.json", as: HomeCases.self)

  try #require(!cases.places.isEmpty && !cases.moves.isEmpty && !cases.presets.isEmpty && !cases.shown.isEmpty)
  try #require(!cases.folded.isEmpty)

  for item in cases.places {
    let cards = item.cards.compactMap(HomeCard.init)

    #expect(HomeCases.placed(HomeGrid.phoneOrder(cards)) == item.placed, "\(item.name)")
  }

  for item in cases.moves {
    let cards = item.cards.compactMap(HomeCard.init)

    #expect(HomeCases.placed(HomeGrid.move(cards, id: item.id, to: item.to)) == item.placed, "\(item.name)")
  }

  for item in cases.shown {
    let cards = item.cards.compactMap(HomeCard.init)

    #expect(HomeCases.placed(HomeGrid.shown(cards, off: item.off)) == item.placed, "\(item.name)")
    #expect(
      HomeCases.placed(HomeGrid.shown(HomeGrid.placed(cards, off: item.off), off: item.off)) == item.placed,
      "\(item.name), placed first")
  }

  for item in cases.folded {
    let cards = item.cards.compactMap(HomeCard.init)

    #expect(HomeCases.placed(HomeGrid.folded(cards, quiet: item.quiet)) == item.placed, "\(item.name)")
  }

  for item in cases.presets {
    let kind = try #require(HomeCard.Kind(rawValue: item.kind))
    let shows = item.shows.flatMap(HomeCard.Shows.init) ?? .now
    let sizes = Dictionary(
      uniqueKeysWithValues: HomeGrid.presets(kind, shows: shows).map {
        ($0.key.rawValue, HomeCases.Presets.Size(w: $0.value.w, h: $0.value.h))
      })

    #expect(sizes == item.sizes, "\(item.kind)")
  }
}

private struct BatchCases: Decodable {
  struct Summary: Decodable {
    let name: String
    let tools: [String]
    let summary: String
  }

  struct Alone: Decodable {
    let name: String
    let toolName: String
    let toolArguments: String
    let standsAlone: Bool
  }

  struct Labeled: Decodable {
    let name: String
    let toolName: String
    let toolArguments: String
    let label: String
  }

  struct Finished: Decodable {
    let name: String
    let toolName: String
    let callArguments: String
    let error: Bool
    let standsAlone: Bool
  }

  let summaries: [Summary]
  let standsAlone: [Alone]
  let labels: [Labeled]
  let results: [Finished]
  let runs: [Run]

  struct Run: Decodable {
    let name: String
    let messages: [Message]
    let folded: [String]
    let shown: [String]
  }
}

private let batchCases = "packages/shared/src/transcript/tool-batches.fixtures.json"

@Test func sumsUpBatchesLikeTypeScript() throws {
  let cases = try sharedFixture(batchCases, as: BatchCases.self).summaries

  try #require(!cases.isEmpty)

  for item in cases {
    let calls = item.tools.map { name in
      ToolCall(
        message: Message(id: name, role: .tool, text: "", toolName: name, toolCallId: name, toolPhase: "call"),
        live: nil, result: nil)
    }

    #expect(Timeline.summary(calls) == item.summary, "\(item.name)")
  }
}

@Test func standsCallsAloneLikeTypeScript() throws {
  let cases = try sharedFixture(batchCases, as: BatchCases.self).standsAlone

  try #require(!cases.isEmpty)

  for item in cases {
    let message = Message(
      id: item.name, role: .tool, text: "", toolName: item.toolName, toolCallId: item.name, toolPhase: "call",
      toolArguments: item.toolArguments)

    #expect(Timeline.standsAlone(message, action: ToolCatalog.action(message)) == item.standsAlone, "\(item.name)")
  }
}

@Test func standsResultsAloneByTheirCallLikeTypeScript() throws {
  let cases = try sharedFixture(batchCases, as: BatchCases.self).results

  try #require(!cases.isEmpty)

  for item in cases {
    let call = Message(
      id: "\(item.name)-call", role: .tool, text: "", toolName: item.toolName, toolCallId: item.name,
      toolPhase: "call", toolArguments: item.callArguments)
    let result = Message(
      id: "\(item.name)-result", role: .tool, text: "", toolName: item.toolName, toolCallId: item.name,
      toolPhase: "result", error: item.error)
    let items = Timeline.items([call, result], tools: [])

    #expect(items.count == 1, "\(item.name)")
    #expect(items.first.map { if case .tool = $0 { true } else { false } } == item.standsAlone, "\(item.name)")
  }
}

private func messageIDs(_ item: TimelineItem) -> [String] {
  switch item {
  case .message(let message): [message.id]
  case .tool(let call): [call.message.id]
  case .batch(_, let calls): calls.map(\.message.id)
  case .run(let run): run.items.flatMap(messageIDs)
  }
}

@Test func foldsARunBehindItsReportLikeTypeScript() throws {
  let cases = try sharedFixture(batchCases, as: BatchCases.self).runs

  try #require(!cases.isEmpty)

  for item in cases {
    let items = Timeline.items(item.messages, tools: [])
    let runs = items.filter { if case .run = $0 { true } else { false } }
    let rest = items.filter { if case .run = $0 { false } else { true } }

    #expect(runs.flatMap(messageIDs) == item.folded, "\(item.name)")
    #expect(rest.flatMap(messageIDs) == item.shown, "\(item.name)")
  }
}

@Test func labelsCallsByActionLikeTypeScript() throws {
  let cases = try sharedFixture(batchCases, as: BatchCases.self).labels

  try #require(!cases.isEmpty)

  for item in cases {
    #expect(
      ToolCatalog.label(item.toolName, action: ToolCatalog.action(item.toolArguments)) == item.label, "\(item.name)")
  }
}
