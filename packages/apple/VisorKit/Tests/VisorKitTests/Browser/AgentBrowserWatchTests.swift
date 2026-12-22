import Testing

@testable import VisorKit

struct AgentBrowserWatchTests {
  private static func browser(_ tabs: [String], active: String) -> TicketBrowser {
    TicketBrowser(
      id: "browser", url: "", tabs: tabs.map { TicketBrowser.Tab(id: $0, url: "", title: "", favicon: nil) },
      active: active)
  }

  @Test func theSameTabsAreNewOnlyOnce() {
    var watch = AgentBrowserWatch()
    let browser = Self.browser(["a", "b"], active: "b")

    #expect(watch.hasNewTab(browser, in: "chat"))
    #expect(watch.moved(browser, in: "chat"))

    watch.saw(browser, in: "chat")

    #expect(!watch.hasNewTab(browser, in: "chat"))
    #expect(!watch.moved(browser, in: "chat"))
    #expect(watch.hasNewTab(browser, in: "another chat"))
  }

  @Test func anotherTabOrAnotherActiveOneIsNew() {
    var watch = AgentBrowserWatch()

    watch.saw(Self.browser(["a", "b"], active: "b"), in: "chat")

    #expect(watch.moved(Self.browser(["a", "b"], active: "a"), in: "chat"))
    #expect(!watch.hasNewTab(Self.browser(["a"], active: "a"), in: "chat"))
    #expect(watch.hasNewTab(Self.browser(["a", "c"], active: "a"), in: "chat"))
  }

  @Test func aBrowserThatWentAwayIsNewWhenItComesBack() {
    var watch = AgentBrowserWatch()
    let browser = Self.browser(["a"], active: "a")

    watch.saw(browser, in: "chat")
    watch.saw(nil, in: "chat")

    #expect(watch.hasNewTab(browser, in: "chat"))
  }
}
