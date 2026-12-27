import SwiftUI
import VisorKit
import os

@Observable
final class BrowserPaneModel {
  var conversation: String?
  var isGeneral: Bool
  let session: BrowserSession
  @ObservationIgnored private var restoredURLs: [URL]
  @ObservationIgnored private var restoredActive: Int

  init(conversation: String? = nil, isGeneral: Bool = false, urls: [String] = [], active: Int = 0) {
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

    return .browser(conversation: conversation, isGeneral: isGeneral, urls: urls, active: active)
  }

  var title: String { session.shown?.label ?? "Browser" }

  var subtitle: String? { session.shown?.address?.host(percentEncoded: false) }

  func start(_ reach: BrowserReach) {
    if session.tabs.isEmpty, !restoredURLs.isEmpty {
      let urls = restoredURLs
      let activeIndex = restoredActive

      restoredURLs = []
      restoredActive = 0

      for url in urls { session.add(reach, url: url, asleep: true) }

      session.select(session.tabs[session.tabs.indices.contains(activeIndex) ? activeIndex : 0].id)
    } else {
      session.start(reach)
    }
  }

  func detachConversation() {
    conversation = nil
    session.detachConversation()
  }

  func end() { session.closeAll() }

  func detach() {
    guard !session.tabs.isEmpty else { return }

    let kept = session.tabs.filter { $0.serverTabID == nil && $0.address != nil }

    restoredURLs = kept.compactMap(\.address)
    restoredActive = kept.firstIndex { $0.id == session.shown?.id } ?? 0
    session.closeAll()
  }
}

@Observable
final class BrowserSession {
  private(set) var conversation: String?
  private(set) var isGeneral: Bool
  private(set) var picker: BrowserPicker?
  private(set) var tabs: [BrowserTab] = []
  private(set) var active: BrowserTab.ID? {
    didSet {
      shown?.wake()
      context = shown?.context ?? context
    }
  }
  var choosingTab = false
  @ObservationIgnored private var context: BrowserContext?
  @ObservationIgnored private var closedServerTabs: Set<String> = []
  @ObservationIgnored private var joiningServerTabs: Set<String> = []

  init(conversation: String?, isGeneral: Bool) {
    self.conversation = conversation
    self.isGeneral = isGeneral
    picker = conversation.map(BrowserPicker.init(conversation:))
    ExtensionWindows.shared.add(self)
  }

  isolated deinit { closeAll() }

  var shown: BrowserTab? { tabs.first { $0.id == active } ?? tabs.first }

  func detachConversation() {
    picker?.stop()
    picker = nil
    conversation = nil
  }

  func start(_ reach: BrowserReach) {
    if tabs.isEmpty { add(reach, url: nil) }
  }

  func newTab() {
    if let shown, shown.address == nil { shown.start.focusField() } else { choosingTab = true }
  }

  @discardableResult func add(
    _ reach: BrowserReach, url: URL?, serverTabID: String? = nil, asleep: Bool = false
  ) -> BrowserTab {
    let tab = BrowserTab(
      url: url, conversation: conversation, isGeneral: isGeneral, serverTabID: serverTabID, asleep: asleep
    ) { [weak self] popupURL in
      self?.addPopup(popupURL, from: serverTabID, reach: reach)
    } inspects: { [weak self] element in
      if let self { PaneStore.shared.showTools(of: self, at: element) }
    } closes: { [weak self] id in
      self?.close(id)
    }

    tabs.append(tab)

    if !asleep { select(tab.id) }

    return tab
  }

  private func addPopup(_ url: URL, from opener: String?, reach: BrowserReach) -> BrowserTab {
    guard let conversation, let opener,
      tabs.contains(where: { $0.serverTabID == opener && BrowserRelayLink.shared.drives($0) })
    else { return add(reach, url: url) }

    let id = AgentBrowserTab.opened(from: opener)
    let tab = add(reach, url: nil, serverTabID: id)

    joiningServerTabs.insert(id)

    Task {
      do {
        try await reach.client.addBrowserTab(id, to: conversation)
      } catch {
        Log.browser.info("A page the agent opened stays the owner's: \(error.localizedDescription)")
      }

      tab.open(url)
    }

    return tab
  }

  func syncServerBrowser(_ browser: TicketBrowser, following: Bool, reach: BrowserReach) {
    if tabs.count == 1, let only = tabs.first, only.serverTabID == nil, only.address == nil {
      close(only.id)
    }

    joiningServerTabs.subtract(browser.tabs.map(\.id))
    dropServerTabs(keeping: Set(browser.tabs.map(\.id)))

    let missing = browser.tabs.map(\.id).filter { id in
      !closedServerTabs.contains(id) && !tabs.contains { $0.serverTabID == id }
    }

    for id in missing { add(reach, url: nil, serverTabID: id) }

    if following || !missing.isEmpty, let activeTab = tabs.first(where: { $0.serverTabID == browser.active }) {
      select(activeTab.id)
    }
  }

  func dropServerTabs(keeping kept: Set<String>) {
    closedServerTabs.formIntersection(kept)

    let known = kept.union(joiningServerTabs)

    for tab in tabs where tab.serverTabID.map({ !known.contains($0) }) ?? false { remove(tab.id) }
  }

  func select(_ id: BrowserTab.ID) {
    guard id != active else { return }

    picker?.stop()
    active = id
  }

  func move(from offsets: IndexSet, to destination: Int) { tabs.move(fromOffsets: offsets, toOffset: destination) }

  func close(_ id: BrowserTab.ID) {
    if let closed = tabs.first(where: { $0.id == id })?.serverTabID { closedServerTabs.insert(closed) }

    remove(id)
  }

  private func remove(_ id: BrowserTab.ID) {
    guard let index = tabs.firstIndex(where: { $0.id == id }) else { return }

    if id == shown?.id {
      picker?.stop()
      active = tabs.indices.contains(index + 1) ? tabs[index + 1].id : index > 0 ? tabs[index - 1].id : nil
    }

    tabs.remove(at: index).close()
  }

  func dressTools() {
    for tab in tabs { tab.tools?.dress() }
  }

  func stopInspecting() {
    for tab in tabs { tab.stopInspecting() }
  }

  func closeAll() {
    picker?.stop()
    for tab in tabs { tab.close() }
    tabs = []
    closedServerTabs = []
    joiningServerTabs = []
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
