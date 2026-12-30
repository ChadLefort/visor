import AppKit
import Observation
import VisorKit

extension PaneStore {
  private static let toolsShare = 0.35

  func toolsPane(of session: BrowserSession) -> PaneID? {
    models.values.first { $0.tools?.session === session }?.id
  }

  var shownBrowser: BrowserSession? { active.tools == nil ? activeBrowser : nil }

  var activeBrowser: BrowserSession? { active.tools?.session ?? browser(in: active) }

  private func browser(in pane: PaneModel) -> BrowserSession? {
    if let session = pane.browserPane?.session { return session }

    guard pane.isPage, pane.navigation.shown(among: app.tabs) == .sites,
      pane.navigation.paths[.sites, default: []].isEmpty
    else { return nil }

    return BrowserPlace.shared.model.session
  }

  func toggleTools(of session: BrowserSession) {
    if let open = toolsPane(of: session) { closeTools(open) } else { showTools(of: session) }
  }

  func showTools(of session: BrowserSession, at element: CGPoint? = nil) {
    if let open = toolsPane(of: session) {
      focusPane(open)
    } else {
      let owner = browser(in: active) === session ? active : models.values.first { browser(in: $0) === session }
      let browser = (owner ?? active).id
      let anchor = floats(browser) ? shown.focused : browser

      guard
        let pane = open(.down, beside: anchor, share: Self.toolsShare) ?? open(.down, beside: anchor)
          ?? open(.right, beside: anchor)
      else { return NSSound.beep() }

      models[pane]?.show(.tools(BrowserToolsModel(session: session, browser: browser)))
      followBrowser(of: pane)
    }

    session.shown?.inspect(at: element)
  }

  func closeTools(_ pane: PaneID) {
    guard models[pane]?.tools != nil else { return }

    if shown.panes.contains(pane) || floats(pane) { return close(pane) }

    guard let at = workspaces.firstIndex(where: { $0.panes.contains(pane) }) else { return }

    if !workspaces[at].close(pane) { workspaces.remove(at: at) }

    drop([pane])
  }

  private func followBrowser(of pane: PaneID) {
    guard let tools = models[pane]?.tools else { return }

    let gone = withObservationTracking {
      models[tools.browser] == nil || tools.session.tabs.isEmpty
    } onChange: { [weak self] in
      Task { @MainActor in self?.followBrowser(of: pane) }
    }

    if gone { closeTools(pane) }
  }
}
