import Foundation
import Testing

@testable import VisorKit

@Test(arguments: [
  DeepLink.home, .needs, .sentinel, .newChat, .search, .servers, .browser, .chat("chat-79c4f538"), .chat("TEST-428"),
  .reply("TEST-429"),
  .terminal("home"),
  .rex(session: "session:01a1", block: "block:01a2"), .jira(nil), .jira("TEST-428"), .github,
  .pull(repository: "aperture/test-chambers", number: 12), .run(repository: "aperture/test-chambers", id: 99),
  .editor(folder: "/work/R&D chambers", file: "src/a b.ts"),
])
func aLinkReadsBackAsItself(_ link: DeepLink) {
  #expect(DeepLink(link.url) == link)
}

@Test func readsTheLinksTheWebAndToursWrite() {
  #expect(DeepLink(URL(string: "visor://chat/TEST-436")!) == .chat("TEST-436"))
  #expect(
    DeepLink(URL(string: "visor://github/aperture/test-chambers/runs/7")!)
      == .run(repository: "aperture/test-chambers", id: 7))
  #expect(DeepLink(URL(string: "visor://nowhere")!) == nil)
  #expect(DeepLink(URL(string: "https://visor.example/chat/x")!) == nil)
}
