import VisorKit

enum AgentBrowserSync {
  private static var watch = AgentBrowserWatch()

  static func sync(_ dashboard: Dashboard, client: VisorClient, linkedHosts: Set<String>) {
    guard CEFRuntime.shared.isBundled else { return }

    let reach = BrowserReach(client: client, linkedHosts: linkedHosts)

    for ticket in dashboard.tickets + (dashboard.chats ?? []) { sync(ticket, reach: reach) }
  }

  private static func sync(_ ticket: Ticket, reach: BrowserReach) {
    let store = PaneStore.shared
    let open = store.linkedPane(for: ticket.key, kind: .browser)

    guard let browser = ticket.browser, !browser.tabs.isEmpty else {
      watch.saw(nil, in: ticket.key)
      open.flatMap { store.models[$0]?.browserPane }?.session.dropServerTabs(keeping: [])

      return
    }

    let opens = open == nil && watch.hasNewTab(browser, in: ticket.key)
    let pane = opens ? opened(for: ticket, in: store) : open

    if let session = pane.flatMap({ store.models[$0]?.browserPane })?.session {
      session.syncServerBrowser(browser, following: watch.moved(browser, in: ticket.key), reach: reach)
    }

    if pane != nil || !opens { watch.saw(browser, in: ticket.key) }
  }

  private static func opened(for ticket: Ticket, in store: PaneStore) -> PaneID? {
    if let beside = store.openLinkedPane(for: ticket.key, kind: .browser, focusing: false) { return beside }

    let browser = PaneContent.browser(conversation: ticket.key, isGeneral: ticket.isChat, urls: [], active: 0)

    return store.newTab(PaneModel(id: PaneID(), content: browser), showing: false)
  }
}
