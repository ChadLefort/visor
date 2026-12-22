import AppKit
import Observation
import VisorKit

extension PaneStore {
  private static let besideWidth = 900.0

  func toolsPane(of session: BrowserSession) -> PaneID? {
    models.values.first { $0.tools?.session === session }?.id
  }

  var shownBrowser: BrowserSession? { active.tools == nil ? activeBrowser : nil }

  private var activeBrowser: BrowserSession? {
    if let session = active.tools?.session ?? active.browserPane?.session { return session }

    guard active.isPage, active.navigation.shown(among: app.tabs) == .sites,
      active.navigation.paths[.sites, default: []].isEmpty
    else { return nil }

    return BrowserPlace.shared.model.session
  }

  // oxlint-disable-next-line visor/comments -- a focused Chromium view keeps key equivalents from SwiftUI's shortcuts
  /// The key monitor asks this, as the developer tools and the page they inspect are both Chromium views.
  func takesToolsKey(_ event: NSEvent) -> Bool {
    guard KeyChord(event) == KeyChord(mod: true, ctrl: false, alt: true, shift: false, key: "i"),
      let window = event.window, PaneWindows.shared.holdsPanes(window), window.attachedSheet == nil,
      let session = activeBrowser, toolsPane(of: session) != nil || session.shown?.address != nil
    else { return false }

    toggleTools(of: session)

    return true
  }

  func toggleTools(of session: BrowserSession) {
    if let open = toolsPane(of: session) { closeTools(open) } else { showTools(of: session) }
  }

  func showTools(of session: BrowserSession, at element: CGPoint? = nil) {
    if let open = toolsPane(of: session) {
      focusPane(open)
    } else {
      let browser = active.id
      let anchor = floats(browser) ? shown.focused : browser
      let width = shown.frames(in: bounds).panes[anchor]?.width ?? bounds.width
      let (side, other): (PaneSide, PaneSide) = width >= Self.besideWidth ? (.right, .down) : (.down, .right)

      guard let pane = open(side, beside: anchor) ?? open(other, beside: anchor) else { return NSSound.beep() }

      models[pane]?.show(BrowserToolsModel(session: session, browser: browser))
      followBrowser(of: pane)
    }

    session.shown?.inspect(at: element)
  }

  func closeTools(_ pane: PaneID) {
    guard models[pane]?.tools != nil else { return }

    if shown.panes.contains(pane) || floats(pane) { return close(pane) }

    guard let at = workspaces.firstIndex(where: { $0.panes.contains(pane) }) else { return }

    if !workspaces[at].close(pane) { workspaces.remove(at: at) }

    forget([pane])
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
