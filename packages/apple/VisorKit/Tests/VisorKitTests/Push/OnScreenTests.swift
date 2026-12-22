import Foundation
import Testing

@testable import VisorKit

private func alert(_ fields: String) throws -> PushAlert {
  try JSONDecoder().decode(PushAlert.self, from: Data(#"{"title":"Done","body":"Replied","exp":0,\#(fields)}"#.utf8))
}

@Test func anAlertFromThePhonesOwnVisorIsAboutTheConversationOpenThere() throws {
  let reply = try alert(#""key":"chat-1","path":"/chat/chat-1""#)

  #expect(reply.isAbout(OnScreen(.chat("chat-1"), on: nil)))
  #expect(!reply.isAbout(OnScreen(.chat("chat-2"), on: nil)))
  #expect(!reply.isAbout(OnScreen(.chat("chat-1"), on: "https://studio.example")))
}

@Test func anAlertRelayedFromALinkedVisorIsAboutTheConversationOpenOnThatVisor() throws {
  let reply = try alert(#""url":"https://studio.example/chat/chat-1""#)

  #expect(reply.isAbout(OnScreen(.chat("chat-1"), on: "https://studio.example:443")))
  #expect(!reply.isAbout(OnScreen(.chat("chat-1"), on: nil)))
  #expect(!reply.isAbout(OnScreen(.chat("chat-1"), on: "https://desk.example")))
  #expect(!reply.isAbout(OnScreen(.chat("chat-2"), on: "https://studio.example")))
}

@Test func aTerminalAlertIsAboutThePaneOpenOnItsVisor() throws {
  let own = try alert(#""path":"/rex/s1/b1""#)
  let relayed = try alert(#""url":"https://studio.example/rex/s1/b1""#)

  #expect(own.isAbout(OnScreen(.rex(session: "s1", block: "b1"), on: nil)))
  #expect(!own.isAbout(OnScreen(.rex(session: "s1", block: "b2"), on: nil)))
  #expect(relayed.isAbout(OnScreen(.rex(session: "s1", block: "b1"), on: "https://studio.example")))
  #expect(!relayed.isAbout(OnScreen(.chat("s1"), on: "https://studio.example")))
}
