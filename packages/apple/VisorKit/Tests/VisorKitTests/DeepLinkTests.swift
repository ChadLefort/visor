import Foundation
import Testing

@testable import VisorKit

@Test(arguments: [
  DeepLink.home, .needs, .chats, .terminals, .settings, .todos, .calendar, .code, .work, .mascot, .newChat, .search,
  .servers, .server("cake"), .browser, .bot, .usage, .chat("chat-79c4f538"), .chat("TEST-428"),
  .reply("TEST-429"), .linked("TEST-430", instance: "https://visor-m3.local:3141"),
  .terminal("home"),
  .rex(session: "session:01a1", block: "block:01a2"), .jira(nil), .jira("TEST-428"), .github,
  .pull(repository: "aperture/test-chambers", number: 12), .run(repository: "aperture/test-chambers", id: 99),
  .editor(directory: "/work/R&D chambers", file: "src/a b.ts"),
])
func aLinkReadsBackAsItself(_ link: DeepLink) {
  #expect(DeepLink(link.url) == link)
}

@Test func readsTheLinksTheWebAndToursWrite() throws {
  #expect(DeepLink(try #require(URL(string: "visor://chat/TEST-436"))) == .chat("TEST-436"))
  #expect(
    DeepLink(try #require(URL(string: "visor://github/aperture/test-chambers/runs/7")))
      == .run(repository: "aperture/test-chambers", id: 7))
  // Auth callbacks are handled only inside ASWebAuthenticationSession, never as external deep links.
  #expect(DeepLink(try #require(URL(string: "visor://auth?claim=one-time-claim"))) == nil)
  #expect(DeepLink(try #require(URL(string: "visor://auth?error=unauthorized"))) == nil)
  #expect(DeepLink(try #require(URL(string: "visor://auth"))) == nil)
  #expect(DeepLink(try #require(URL(string: "visor://auth?claim="))) == nil)
  #expect(DeepLink(try #require(URL(string: "visor://nowhere"))) == nil)
  #expect(DeepLink(try #require(URL(string: "https://visor.example/chat/x"))) == nil)
  #expect(
    DeepLink.fromPath("/rex/session%3A01a1/block%3A01a2")
      == .rex(session: "session:01a1", block: "block:01a2"))
  #expect(DeepLink.fromPath("/chat/TEST-436") == .chat("TEST-436"))
  #expect(DeepLink.fromPath("/servers/cake") == .server("cake"))
  #expect(DeepLink.fromPath("/servers") == .servers)
  #expect(DeepLink.fromPath("/usage") == .usage)
  #expect(DeepLink.fromPath("//evil.example/chat/TEST-436") == nil)
}
