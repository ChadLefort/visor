import VisorKit

// Mirrors server-opened chat browser panes into Visor Native's chat-linked BrowserPaneModels so
// agents' navigation, clicks and typing appear live in that conversation's pane.
enum AgentBrowserSync {
  static func sync(_ dashboard: Dashboard, client: VisorClient, linkedHosts: Set<String>) {
    guard CEFRuntime.shared.isBundled else { return }

    let reach = BrowserReach(client: client, linkedHosts: linkedHosts)
    let store = PaneStore.shared

    for ticket in dashboard.tickets {
      if let serverBrowser = ticket.browser, !serverBrowser.tabs.isEmpty {
        if let paneID = store.openLinkedPane(for: ticket.key, kind: .browser, focusing: false),
          let browser = store.models[paneID]?.browserPane
        {
          browser.session.syncServerBrowser(serverBrowser, reach: reach)
        }
      } else if let paneID = store.linkedPane(for: ticket.key, kind: .browser),
        let browser = store.models[paneID]?.browserPane
      {
        // The server dropped this chat's browser (stopped, or its pane never appeared in time).
        browser.session.dropServerTabs(keeping: [])
      }
    }
  }
}
