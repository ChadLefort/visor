import Foundation
import Testing

@testable import VisorKit

private func message(_ fields: [String: Any]) throws -> Message {
  try JSONDecoder().decode(Message.self, from: JSONSerialization.data(withJSONObject: fields))
}

@Test func aSideChatHearsOnlyWhatWasSaid() throws {
  let messages = [
    try message(["id": "1", "role": "user", "text": "Why does the redirect loop?"]),
    try message(["id": "2", "role": "user", "text": "Research the login.", "source": "workflow"]),
    try message([
      "id": "3", "role": "user", "text": "$ ls",
      "shell": ["command": "ls", "output": "src", "status": "done", "exitCode": 0],
    ]),
    try message(["id": "4", "role": "tool", "text": "read src/login.ts"]),
    try message(["id": "5", "role": "assistant", "text": "  The cookie never clears.  "]),
  ]
  let context = SideChatContext.make(try demoTicket(["kind": "chat"]), messages: messages)

  #expect(context.contains("Owner: Why does the redirect loop?\n\nVisor: The cookie never clears."))
  #expect(!context.contains("Research the login"))
  #expect(!context.contains("$ ls"))
  #expect(!context.contains("read src/login.ts"))
}

@Test func aSideChatKeepsTheLatestTwelveEachClipped() throws {
  let messages = try (1...20).map { try message(["id": "\($0)", "role": "user", "text": "Message \($0)"]) }
  let context = SideChatContext.make(try demoTicket(), messages: messages)

  #expect(!context.contains("Message 8\n"))
  #expect(context.contains("Owner: Message 9\n"))
  #expect(context.hasSuffix("Owner: Message 20"))

  let long = SideChatContext.make(
    try demoTicket(), messages: [try message(["id": "1", "role": "user", "text": String(repeating: "a", count: 2500)])])

  #expect(long.hasSuffix(String(repeating: "a", count: 2000) + "…"))
}

@Test func aSideChatNamesWhereItWasAsked() throws {
  let chat = SideChatContext.make(try demoTicket(["kind": "chat", "key": "chat-1"]), messages: [])
  let ticket = SideChatContext.make(try demoTicket(["kind": "coding", "key": "TEST-428"]), messages: [])

  #expect(chat.contains("(chat-1, /chat/chat-1)"))
  #expect(ticket.contains("(TEST-428, /development/TEST-428)"))
  #expect(!chat.contains("Its latest messages"))
}
