import VisorKit

// Mirrors server-opened chat browser panes into Visor Native's chat-linked BrowserPaneModels so
// agents' navigation, clicks and typing appear live in that conversation's pane.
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
    let pane = opens ? store.openLinkedPane(for: ticket.key, kind: .browser, focusing: false) : open

    if let session = pane.flatMap({ store.models[$0]?.browserPane })?.session {
      session.syncServerBrowser(browser, following: watch.moved(browser, in: ticket.key), reach: reach)
    }

    if pane != nil || !opens { watch.saw(browser, in: ticket.key) }
  }
}
