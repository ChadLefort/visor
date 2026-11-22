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

@Test func readsEveryMessageThePagePosts() throws {
  let messages = try protocolCases().messages.map {
    try JSONDecoder().decode(EditorMessage.self, from: JSONEncoder().encode($0))
  }
  var kinds = Set<String>()

  for message in messages {
    switch message {
    case .ready: kinds.insert("ready")
    case .selection(let selected): kinds.insert("selection \(selected)")
    case .comments(let report): kinds.insert("comments \(report.threads.map(\.label))")
    case .compose(let request): kinds.insert("compose \(request.label)")
    case .open(let ids): kinds.insert("open \(ids)")
    case .tabs(let report): kinds.insert("tabs \(report.tabs.count)")
    case .changes(let report):
      kinds.insert("changes \(report.scope) \(report.files.map(\.name)) \(report.scopes.count)")
    case .log: kinds.insert("log")
    }
  }

  #expect(kinds.count == messages.count)
  #expect(kinds.contains(#"comments ["src/banner.ts:3-4", "src/banner.ts"]"#))
  #expect(kinds.contains("compose src/banner.ts:2-4"))
  #expect(kinds.contains("compose src/cart.ts:7-8 (old)"))
  #expect(kinds.contains(#"changes branch ["cart.ts", "README.md"] 3"#))
}

@Test func callsOnlyThePagesMethodsAndCommands() throws {
  #expect(Set(EditorMethod.allCases.map(\.rawValue)) == Set(try protocolCases().methods.keys))
  #expect(EditorCommand.allCases.map(\.rawValue) == (try protocolCases().commands))
}

@Test func turnsDownAMessageItDoesntKnow() {
  #expect(throws: DecodingError.self) { try EditorMessage(body: ["type": "shout"]) }
}
