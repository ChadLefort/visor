import VisorKit

enum AgentBrowserSync {
  private static var watch = AgentBrowserWatch()

  static func sync(_ dashboard: Dashboard, client: VisorClient) {
    guard CEFRuntime.shared.isBundled else { return }

    for ticket in dashboard.tickets + (dashboard.chats ?? []) { sync(ticket, client: client) }
  }

  private static func sync(_ ticket: Ticket, client: VisorClient) {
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
      session.syncServerBrowser(browser, following: watch.moved(browser, in: ticket.key), client: client)
    }

    if pane != nil || !opens { watch.saw(browser, in: ticket.key) }
  }

  private static func opened(for ticket: Ticket, in store: PaneStore) -> PaneID? {
    if let beside = store.openLinkedPane(for: ticket.key, kind: .browser, focusing: false) { return beside }

    let browser = PaneContent.browser(conversation: ticket.key, isGeneral: ticket.isChat, urls: [], active: 0)

    return store.newTab(PaneModel(id: PaneID(), content: browser), showing: false)
  }
}
