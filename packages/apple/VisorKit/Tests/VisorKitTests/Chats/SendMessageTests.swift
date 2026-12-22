import Foundation
import Testing

@testable import VisorKit

private func sentBody() throws -> [String: JSONValue] {
  try JSONDecoder().decode([String: JSONValue].self, from: try #require(StubProtocol.seenBody))
}

extension StubbedNetworkTests {
  @Test func onlyATypedMessageAsksTheServerToReadItsMentions() async throws {
    StubProtocol.handler = nil
    StubProtocol.answer = (200, [:], #"{"ok":true}"#)

    let client = VisorClient(
      server: Server(origin: try #require(URL(string: "https://glados.aperture.example"))), cookie: nil,
      configuration: stubConfiguration())

    try await client.sendMessage("@openai-codex/gpt-5.5-codex review it", readMentions: true, to: "TEST-1")
    #expect(StubProtocol.seen?.url?.path == "/api/tickets/TEST-1/messages")
    #expect(try sentBody()["readMentions"] == .bool(true))
    #expect(try sentBody()["content"] == .string("@openai-codex/gpt-5.5-codex review it"))

    try await client.sendMessage("@openai-codex/gpt-5.5-codex review it", to: "TEST-1")
    #expect(try sentBody()["readMentions"] == nil)

    try await client.messageAgent("7", "look again", in: "TEST-1")
    #expect(try sentBody()["readMentions"] == nil)
  }

  @Test func aNewChatAsksTheServerToReadItsMentions() throws {
    var chat = NewChat(content: "@tower check the deploy")

    chat.readMentions = true

    let body = try JSONDecoder().decode([String: JSONValue].self, from: JSONEncoder().encode(chat))

    #expect(body["readMentions"] == .bool(true))
    #expect(body["handOffMentioned"] == nil)
  }
}
