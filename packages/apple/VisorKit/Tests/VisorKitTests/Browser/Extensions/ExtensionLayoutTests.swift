import Testing

@testable import VisorKit

struct ExtensionLayoutTests {
  private func tab(
    _ id: Int, _ url: String = "https://a.test/", title: String? = nil, loading: Bool = false
  )
    -> ExtensionLayout.Tab
  {
    ExtensionLayout.Tab(id: id, url: url, title: title, loading: loading)
  }

  private func window(
    _ id: Int, _ tabs: [ExtensionLayout.Tab], active: Int? = nil, isPrivate: Bool = false
  )
    -> ExtensionLayout.Window
  {
    ExtensionLayout.Window(
      id: id, isPrivate: isPrivate, width: 800, height: 600, tabs: tabs, active: active ?? tabs.first?.id)
  }

  @Test func theSamePanesSayNothing() {
    let layout = ExtensionLayout(windows: [window(1, [tab(10), tab(11)])])

    #expect(layout.events(since: layout).isEmpty)
  }

  @Test func aNewTabIsCreatedAndThenShown() {
    let before = ExtensionLayout(windows: [window(1, [tab(10)])])
    let after = ExtensionLayout(windows: [window(1, [tab(10), tab(11)], active: 11)])

    #expect(
      after.events(since: before) == [
        ExtensionEvent(.created, tab: 11, window: 1, isPrivate: false),
        ExtensionEvent(.activated, tab: 11, window: 1, isPrivate: false),
      ])
  }

  @Test func aPageThatLoadsSaysItsAddressAndThenThatItsDone() {
    let old = ExtensionLayout(windows: [window(1, [tab(10)])])
    let loading = ExtensionLayout(windows: [window(1, [tab(10, "https://b.test/", loading: true)])])
    let done = ExtensionLayout(windows: [window(1, [tab(10, "https://b.test/", title: "B")])])

    #expect(
      loading.events(since: old)
        == [ExtensionEvent(.updated, tab: 10, window: 1, status: "loading", url: true, isPrivate: false)])
    #expect(
      done.events(since: loading)
        == [ExtensionEvent(.updated, tab: 10, window: 1, status: "complete", title: true, isPrivate: false)])
  }

  @Test func aClosedPaneTakesItsTabsWithIt() {
    let before = ExtensionLayout(windows: [window(2, [tab(20)], isPrivate: true), window(1, [tab(10)])])
    let after = ExtensionLayout(windows: [window(1, [tab(10)])])

    #expect(
      after.events(since: before) == [
        ExtensionEvent(.removed, tab: 20, window: 2, closing: true, isPrivate: true),
        ExtensionEvent(.windowRemoved, window: 2, isPrivate: true),
        ExtensionEvent(.focused, window: 1, isPrivate: false),
      ])
  }

  @Test func focusingAnotherPaneIsOneEvent() {
    let one = window(1, [tab(10)])
    let two = window(2, [tab(20)])

    #expect(
      ExtensionLayout(windows: [two, one]).events(since: ExtensionLayout(windows: [one, two]))
        == [ExtensionEvent(.focused, window: 2, isPrivate: false)])
  }
}
