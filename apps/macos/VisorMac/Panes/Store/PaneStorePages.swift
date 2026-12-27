import AppKit
import VisorKit

extension PaneStore {
  func open(_ spot: History.Spot) {
    if keyed != nil {
      PaneWindows.main?.makeKeyAndOrderFront(nil)
      follow(nil)
    }

    let tabs = [outline.shown] + outline.tabs.filter { $0.id != shownID }
    let pages = tabs.flatMap { tab in
      tab.recent.compactMap { models[$0] }.filter(\.isPage).map { (tab: tab.id, pane: $0) }
    }

    if let same = pages.first(where: { $0.pane.navigation.spot(among: app.tabs).page == spot.page }) {
      return go(to: same.pane, in: same.tab)
    }

    let beside = pages.first { $0.tab == shownID }

    if beside == nil {
      let page = PaneModel(navigation: Navigation(tab: spot.place, paths: [spot.place: spot.path]), showing: .page)

      if newTab(page) != nil { return }
    }

    guard let page = beside ?? pages.first else { return NSSound.beep() }

    page.pane.show(spot.place.path + spot.path, among: app.tabs)
    go(to: page.pane, in: page.tab)
  }

  private func go(to pane: PaneModel, in tab: String) {
    if tab != shownID { show(tab) }

    focus(pane.id)
  }
}
