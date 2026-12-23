/// What of an agent's browser is new since the last dashboard, so a pane that was closed stays closed until the agent
/// opens another tab, and the tab picked in the pane stays picked until the agent moves to another.
public struct AgentBrowserWatch {
  private struct Seen {
    let tabs: Set<String>
    let active: String
  }

  private var seen: [String: Seen] = [:]

  public init() {}

  public func hasNewTab(_ browser: TicketBrowser, in conversation: String) -> Bool {
    !(seen[conversation]?.tabs ?? []).isSuperset(of: browser.tabs.map(\.id))
  }

  public func moved(_ browser: TicketBrowser, in conversation: String) -> Bool {
    seen[conversation]?.active != browser.active
  }

  public mutating func saw(_ browser: TicketBrowser?, in conversation: String) {
    seen[conversation] = browser.map { Seen(tabs: Set($0.tabs.map(\.id)), active: $0.active) }
  }
}
