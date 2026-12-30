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
  case .dialog(let open): #expect(raw["open"] == .bool(open))
  case .comments(let report):
    #expect(report.path == raw["path"]?.string)
    #expect(report.threads.map(\.label) == each(raw, "threads", "label"))
    #expect(
      report.threads.map { $0.spot.map { Double($0.line) } }
        == raw["threads"]?.array?.map { $0["spot"]?["line"]?.number })
    #expect((report.conversations ?? []).map(\.key) == each(raw, "conversations", "key"))
  case .compose(let request):
    #expect(request.label == raw["label"]?.string)
    #expect(request.conversations.count == raw["conversations"]?.array?.count)
  case .open(let ids): #expect(ids.map(JSONValue.string) == raw["ids"]?.array)
  case .snippet(let snippet):
    #expect(snippet.label == raw["label"]?.string)
    #expect(snippet.content == raw["content"]?.string)
  case .reveal(let reveal): #expect(reveal.path == raw["path"]?.string)
  case .tabs(let report): #expect(report.tabs.map(\.path) == each(raw, "tabs", "path"))
  case .changes(let report):
    #expect(report.scope == raw["scope"]?.string)
    #expect(report.scopes.map(\.id) == each(raw, "scopes", "id"))
    #expect(report.scopes.map(\.label) == each(raw, "scopes", "label"))
    #expect(report.unavailable == raw["unavailable"]?.string)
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
  case .unavailable(let file):
    #expect(file.path == raw["path"]?.string)
    #expect(file.reason == raw["reason"]?.string)
  case .history(let history):
    #expect(history.folder == raw["folder"]?.string)
    #expect(raw["back"] == .bool(history.back))
    #expect(raw["forward"] == .bool(history.forward))
  case .log(let text): #expect(text == raw["text"]?.string)
  case .key(let action): #expect(action == raw["action"]?.string)
  }
}

private func changes(for scope: String) throws -> DiffChangesReport {
  let raw = try protocolCases().messages.first { $0["type"]?.string == "changes" && $0["scope"]?.string == scope }
  let report = try JSONDecoder().decode(EditorMessage.self, from: JSONEncoder().encode(raw))

  guard case .changes(let changes) = report else {
    throw DecodingError.typeMismatch(EditorMessage.self, .init(codingPath: [], debugDescription: "Not changes"))
  }

  return changes
}

@Test func comparesAgainstTheCommitTheServerAnswered() throws {
  let compare = try sharedFixture("packages/shared/src/git/git.fixtures.json", as: JSONValue.self)["compare"]
  let scope = try #require(compare?["scope"]?.string)
  let report = try changes(for: scope)

  #expect(DiffChangesReport.commitScope("0f98b1f") == scope)
  #expect(compare?["answer"]?["scope"]?.string == report.scope)
  #expect(report.scopes.last?.id == scope)
  #expect(report.scopes.last?.label == "Against 0f98b1f")
  #expect(report.unavailable == nil)
}

@Test func showsWhyTheServerCannotCompareAgainstACommitItLacks() throws {
  let missing = try sharedFixture("packages/shared/src/git/git.fixtures.json", as: JSONValue.self)["compare"]?[
    "missing"]
  let scope = try #require(missing?["scope"]?.string)
  let report = try changes(for: scope)

  #expect(DiffChangesReport.commitScope("0123456789abc") == scope)
  #expect(missing?["answer"]?["available"] == .bool(false))
  #expect(report.unavailable == missing?["answer"]?["reason"]?.string)
  #expect(report.files.isEmpty)
}

@Test func callsOnlyThePagesMethodsAndCommands() throws {
  #expect(Set(EditorMethod.allCases.map(\.rawValue)) == Set(try protocolCases().methods.keys))
  #expect(EditorCommand.allCases.map(\.rawValue) == (try protocolCases().commands))
}

@Test func turnsDownAMessageItDoesntKnow() {
  #expect(throws: DecodingError.self) { try EditorMessage(body: ["type": "shout"]) }
}
