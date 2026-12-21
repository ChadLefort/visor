import SwiftUI
import VisorKit

@Observable
final class BrowserPaneModel {
  var conversation: String?
  var isGeneral: Bool
  let session: BrowserSession
  @ObservationIgnored private var restoredURLs: [URL]
  @ObservationIgnored private var restoredActive: Int

  init(conversation: String? = nil, isGeneral: Bool = true, urls: [String] = [], active: Int = 0) {
    self.conversation = conversation
    self.isGeneral = isGeneral
    session = BrowserSession(conversation: conversation, isGeneral: isGeneral)
    restoredURLs = urls.compactMap(URL.init(string:))
    restoredActive = active
  }

  var stored: PaneContent {
    let urls =
      session.tabs.isEmpty ? restoredURLs.map(\.absoluteString) : session.tabs.compactMap { $0.address?.absoluteString }
    let active: Int
    if session.tabs.isEmpty {
      active = restoredActive
    } else if let shown = session.shown, let index = session.tabs.firstIndex(where: { $0.id == shown.id }) {
      active = index
    } else {
      active = 0
    }

    return .browser(conversation: conversation, urls: urls, active: active)
  }

  var title: String { session.shown?.label ?? "Browser" }

  var subtitle: String? { session.shown?.address?.host(percentEncoded: false) }

  func start(_ reach: BrowserReach) {
    if session.tabs.isEmpty, !restoredURLs.isEmpty {
      let urls = restoredURLs
      let activeIndex = restoredActive

      restoredURLs = []
      restoredActive = 0

      for url in urls { session.add(reach, url: url) }

      if session.tabs.indices.contains(activeIndex) { session.select(session.tabs[activeIndex].id) }
    } else {
      session.start(reach)
    }
  }

  func detachConversation() {
    conversation = nil
    session.detachConversation()
  }

  func end() { session.closeAll() }
}

@Observable
final class BrowserSession {
  private(set) var conversation: String?
  private(set) var isGeneral: Bool
  private(set) var picker: BrowserPicker?
  private(set) var tabs: [BrowserTab] = []
  private(set) var active: BrowserTab.ID?

  init(conversation: String? = nil, isGeneral: Bool = true) {
    self.conversation = conversation
    self.isGeneral = isGeneral
    picker = conversation.map(BrowserPicker.init(conversation:))
  }

  var shown: BrowserTab? { tabs.first { $0.id == active } ?? tabs.first }

  func detachConversation() {
    picker?.stop()
    picker = nil
    conversation = nil
  }

  func start(_ reach: BrowserReach) {
    if tabs.isEmpty { add(reach, url: nil) }
  }

  @discardableResult func add(_ reach: BrowserReach, url: URL?, serverTabID: String? = nil) -> BrowserTab {
    var created: BrowserTab?
    let tab = BrowserTab(
      url: url, conversation: conversation, isGeneral: isGeneral, serverTabID: serverTabID
    ) { [weak self] popupURL in
      self?.add(reach, url: popupURL)
    } closes: { [weak self] in
      if let self, let id = created?.id { self.close(id) }
    }
    created = tab

    tabs.append(tab)
    select(tab.id)

    return tab
  }

  // Ensures every tab the server opened for this conversation has a CEF view with its marker title.
  func syncServerBrowser(_ browser: TicketBrowser, reach: BrowserReach) {
    // Drop a lone blank unlinked start tab once the server attaches a managed tab.
    if tabs.count == 1, let only = tabs.first, only.serverTabID == nil, only.address == nil {
      close(only.id)
    }

    dropServerTabs(keeping: Set(browser.tabs.map(\.id)))

    for serverTab in browser.tabs {
      if tabs.contains(where: { $0.serverTabID == serverTab.id }) { continue }

      add(reach, url: nil, serverTabID: serverTab.id)
    }

    if let activeTab = tabs.first(where: { $0.serverTabID == browser.active }) {
      select(activeTab.id)
    }
  }

  // Closes the tabs the server opened that it no longer lists, leaving the owner's own tabs.
  func dropServerTabs(keeping kept: Set<String>) {
    for tab in tabs where tab.serverTabID.map({ !kept.contains($0) }) ?? false { close(tab.id) }
  }

  func select(_ id: BrowserTab.ID) {
    guard id != active else { return }

    picker?.stop()
    active = id
  }

  func close(_ id: BrowserTab.ID) {
    guard let index = tabs.firstIndex(where: { $0.id == id }) else { return }

    if id == shown?.id {
      picker?.stop()
      active = tabs.indices.contains(index + 1) ? tabs[index + 1].id : index > 0 ? tabs[index - 1].id : nil
    }

    tabs.remove(at: index).close()
  }

  func closeAll() {
    picker?.stop()
    for tab in tabs { tab.close() }
    tabs = []
    if let conversation, !isGeneral {
      CEFRuntime.shared.releasePrivateContext(for: conversation)
    }
  }

  func open(_ url: URL, _ reach: BrowserReach, sameTab: (URL) -> Bool) {
    if let existing = tabs.first(where: { $0.address.map { $0 == url || sameTab($0) } ?? false }) {
      return select(existing.id)
    }

    if let shown, shown.address == nil { return shown.open(url) }

    add(reach, url: url)
  }
}

struct BrowserReach {
  let client: VisorClient
  let linkedHosts: Set<String>
}

#if DEBUG
  // oxlint-disable-next-line visor/comments -- launch arguments passed by the screenshot capture scripts
  /// For screenshots: `-openBrowser URL` opens the pane beside the conversation shown on that page, `-browserPickTake
  /// SELECTOR` picks that element into the draft once it loads, and `-browserPick SELECTOR` leaves pick mode on with the
  /// element highlighted, both through the picker's own pointer path.
  enum BrowserLaunch {
    static let url = UserDefaults.standard.string(forKey: "openBrowser").flatMap(URL.init(string:))
    static let take = UserDefaults.standard.string(forKey: "browserPickTake")
    static let hover = UserDefaults.standard.string(forKey: "browserPick")
  }
#endif
