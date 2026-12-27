import Foundation
import VisorKit

final class Presence {
  typealias Shown = (screen: OnScreen, key: String, client: VisorClient?)

  private final class Page {
    let id = "ios-" + UUID().uuidString.lowercased().prefix(18)
    var shown: Shown

    init(_ shown: Shown) { self.shown = shown }
  }

  private var pages: [Page] = []
  private var away = false

  func shows(where matches: (OnScreen) -> Bool) -> Bool { pages.contains { matches($0.shown.screen) } }

  // oxlint-disable-next-line visor/comments -- the server drops presence that stops reporting
  /// The server forgets a page that stops saying what it shows, so this reports what `showing` gives as often as the
  /// server asks. The page counts as on screen until this is cancelled.
  func follow(_ showing: () -> Shown) async {
    let page = Page(showing())
    var every = VisorClient.presenceEvery

    pages.append(page)

    defer {
      pages.removeAll { $0 === page }
      tell(page, showing: nil)
    }

    while !Task.isCancelled {
      page.shown = showing()
      every = await report(page) ?? every
      try? await Task.sleep(for: every)
    }
  }

  // oxlint-disable-next-line visor/comments -- how the server counts a closed app
  // The server counts a closed app as looking for up to two missed reports, taking what finished as seen.
  func background() {
    away = true
    for page in pages { tell(page, showing: nil) }
  }

  func foreground() {
    away = false
    for page in pages { tell(page, showing: page.shown.key) }
  }

  private func report(_ page: Page) async -> Duration? {
    guard !away else { return nil }

    let every = try? await page.shown.client?.present(page.shown.key, page: page.id)

    if away { tell(page, showing: nil) }

    return every
  }

  private func tell(_ page: Page, showing key: String?) {
    Notifications.tell(page.shown.client) { [id = page.id] in try await $0.present(key, page: id) }
  }
}
