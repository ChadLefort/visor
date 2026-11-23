import Foundation
import Testing

@testable import VisorKit

private struct ProtocolCases: Decodable {
  let messages: [JSONValue]
  let methods: [String: JSONValue]
  let commands: [String]
}

private func protocolCases() throws -> ProtocolCases {
  try sharedFixture("apps/app/src/web/code/phone-protocol.fixtures.json")
}

/// What a field of the raw message holds in each of its items.
private func each(_ raw: JSONValue, _ list: String, _ field: String) -> [String] {
  raw[list]?.array?.compactMap { $0[field]?.string } ?? []
}

@Test(arguments: try protocolCases().messages)
func readsEveryMessageThePagePosts(_ raw: JSONValue) throws {
  let message = try JSONDecoder().decode(EditorMessage.self, from: JSONEncoder().encode(raw))
  let type = raw["type"]?.string

  switch message {
  case .ready: #expect(type == "ready")
  case .selection(let selected): #expect(raw["selected"] == .bool(selected))
  case .comments(let report):
    #expect(report.path == raw["path"]?.string)
    #expect(report.threads.map(\.label) == each(raw, "threads", "label"))
  case .compose(let request):
    #expect(request.label == raw["label"]?.string)
    #expect(request.conversations.count == raw["conversations"]?.array?.count)
  case .open(let ids): #expect(ids.map(JSONValue.string) == raw["ids"]?.array)
  case .tabs(let report): #expect(report.tabs.map(\.path) == each(raw, "tabs", "path"))
  case .changes(let report):
    #expect(report.scope == raw["scope"]?.string)
    #expect(report.scopes.map(\.id) == each(raw, "scopes", "id"))
    #expect(report.files.map(\.path) == each(raw, "files", "path"))
    #expect(report.files.map(\.change) == each(raw, "files", "change"))
    #expect(report.files.map(\.from) == raw["files"]?.array?.map { $0["from"]?.string })
  case .commit(let report):
    #expect(report.id == raw["id"]?.string)
    #expect(report.files.map(\.path) == each(raw, "files", "path"))
    #expect(report.active == raw["active"]?.string)
  case .gitFile(let report):
    #expect(report.path == raw["path"]?.string)
    #expect(report.side == raw["side"]?.string)
    #expect(Double(report.hunks) == raw["hunks"]?.number)
  case .review(let drafts): #expect(Double(drafts) == raw["drafts"]?.number)
  case .log(let text): #expect(text == raw["text"]?.string)
  }
}

@Test func callsOnlyThePagesMethodsAndCommands() throws {
  #expect(Set(EditorMethod.allCases.map(\.rawValue)) == Set(try protocolCases().methods.keys))
  #expect(EditorCommand.allCases.map(\.rawValue) == (try protocolCases().commands))
}

@Test func turnsDownAMessageItDoesntKnow() {
  #expect(throws: DecodingError.self) { try EditorMessage(body: ["type": "shout"]) }
}
