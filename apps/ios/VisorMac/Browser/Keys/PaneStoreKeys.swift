import AppKit
import VisorKit

extension PaneStore {
  enum BrowserKey {
    case reload, tools
  }

  static let browserKeys: [KeyChord: BrowserKey] = [
    KeyChord(mod: true, key: "r"): .reload,
    KeyChord(key: "F5"): .reload,
    KeyChord(mod: true, alt: true, key: "i"): .tools,
    KeyChord(key: "F12"): .tools,
  ]

  // oxlint-disable-next-line visor/comments -- a focused Chromium view keeps key equivalents from SwiftUI's shortcuts
  /// The key monitor asks this, as the developer tools and the page they inspect are both Chromium views.
  func takesBrowserKey(_ event: NSEvent) -> Bool {
    guard let chord = KeyChord(event), let key = Self.browserKeys[chord], let window = event.window,
      PaneWindows.shared.holdsPanes(window), window.attachedSheet == nil, let session = activeBrowser
    else { return false }

    if !event.isARepeat { press(key, in: session) }

    return true
  }

  private func press(_ key: BrowserKey, in session: BrowserSession) {
    let onPage = session.shown?.address != nil

    switch key {
    case .reload:
      if onPage { session.shown?.reload() } else { Task { await app.sites.refresh(app.queries) } }
    case .tools:
      if onPage || toolsPane(of: session) != nil { toggleTools(of: session) }
    }
  }
}
