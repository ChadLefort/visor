import SwiftUI
import VisorKit
import WebKit

@Observable
final class BrowserPanes {
  static let shared = BrowserPanes()

  private static let openKey = AccountDefaults.key("conversation.browserPanes")
  let width = SidePaneWidth(key: AccountDefaults.key("conversation.browserPaneWidth"), opening: nil)
  private var open: Set<String>
  // oxlint-disable-next-line visor/comments -- SwiftUI flags observed state changed while a view draws
  /// Made as a view first asks, which mustn't count as a change while it draws.
  @ObservationIgnored private var sessions: [String: BrowserSession] = [:]

  private init() {
    open = Set(UserDefaults.standard.stringArray(forKey: Self.openKey) ?? [])
  }

  func shows(_ conversation: String) -> Bool { open.contains(conversation) }

  func label(_ conversation: String) -> String {
    if shows(conversation) { return "Hide browser" }

    return sessions[conversation]?.tabs.isEmpty == false ? "Show browser" : "Open browser"
  }

  func set(_ conversation: String, _ shown: Bool) {
    if shown { open.insert(conversation) } else { open.remove(conversation) }

    #if DEBUG
      if BrowserLaunch.url != nil { return }
    #endif

    UserDefaults.standard.set(open.sorted(), forKey: Self.openKey)
  }

  func session(_ conversation: String) -> BrowserSession {
    if let known = sessions[conversation] { return known }

    let made = BrowserSession(conversation: conversation)

    sessions[conversation] = made

    return made
  }

  func close(_ conversation: String) {
    set(conversation, false)
    sessions.removeValue(forKey: conversation)?.closeAll()
  }
}

@Observable
final class BrowserSession {
  let conversation: String
  let picker: BrowserPicker
  private(set) var tabs: [BrowserTab] = []
  private(set) var active: BrowserTab.ID?
  var expanded = false

  init(conversation: String) {
    self.conversation = conversation
    picker = BrowserPicker(conversation: conversation)
  }

  var shown: BrowserTab? { tabs.first { $0.id == active } ?? tabs.first }

  func start(_ reach: BrowserReach) {
    if tabs.isEmpty { add(reach, url: nil) }
  }

  @discardableResult func add(_ reach: BrowserReach, url: URL?, opened: WKWebViewConfiguration? = nil) -> BrowserTab {
    let tab = BrowserTab(reach, url: url, opened: opened) { [weak self] configuration in
      self?.add(reach, url: nil, opened: configuration).web
    } closes: { [weak self] web in
      if let self, let closed = tabs.first(where: { $0.web === web }) { close(closed.id) }
    }

    tabs.append(tab)
    select(tab.id)

    return tab
  }

  func select(_ id: BrowserTab.ID) {
    guard id != active else { return }

    picker.stop()
    active = id
  }

  func close(_ id: BrowserTab.ID) {
    guard let index = tabs.firstIndex(where: { $0.id == id }) else { return }

    if id == shown?.id {
      picker.stop()
      active = tabs.indices.contains(index + 1) ? tabs[index + 1].id : index > 0 ? tabs[index - 1].id : nil
    }

    tabs.remove(at: index).close()
  }

  func closeAll() {
    picker.stop()
    for tab in tabs { tab.close() }
    tabs = []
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
