import Foundation

public struct ExtensionLayout: Equatable, Sendable {
  public struct Tab: Equatable, Sendable {
    public let id: Int
    public let url: String?
    public let title: String?
    public let loading: Bool

    public init(id: Int, url: String?, title: String?, loading: Bool) {
      self.id = id
      self.url = url
      self.title = title
      self.loading = loading
    }
  }

  public struct Window: Equatable, Sendable {
    public let id: Int
    public let isPrivate: Bool
    public let width: Int
    public let height: Int
    public let tabs: [Tab]
    public let active: Int?

    public init(id: Int, isPrivate: Bool, width: Int, height: Int, tabs: [Tab], active: Int?) {
      self.id = id
      self.isPrivate = isPrivate
      self.width = width
      self.height = height
      self.tabs = tabs
      self.active = active
    }
  }

  public let windows: [Window]

  public init(windows: [Window] = []) { self.windows = windows }

  // oxlint-disable-next-line visor/comments -- the extension's own Chromium adds the rest, as far as its permissions allow
  /// What the extensions' script asks for. It names tabs only by their number.
  public var answer: [[String: Any]] {
    windows.map { window in
      [
        "id": window.id, "incognito": window.isPrivate, "width": window.width, "height": window.height,
        "tabs": window.tabs.map(\.id), "active": window.active ?? NSNull(),
      ]
    }
  }

  public func events(since old: ExtensionLayout) -> [ExtensionEvent] {
    let before = old.places
    let after = places
    var events: [ExtensionEvent] = []

    for window in windows where !old.windows.contains(where: { $0.id == window.id }) {
      events.append(ExtensionEvent(.windowCreated, window: window.id, isPrivate: window.isPrivate))
    }

    for (window, tab) in old.windows.flatMap({ window in window.tabs.map { (window, $0) } }) where after[tab.id] == nil
    {
      let closing = !windows.contains { $0.id == window.id }

      events.append(
        ExtensionEvent(.removed, tab: tab.id, window: window.id, closing: closing, isPrivate: window.isPrivate))
    }

    for window in old.windows where !windows.contains(where: { $0.id == window.id }) {
      events.append(ExtensionEvent(.windowRemoved, window: window.id, isPrivate: window.isPrivate))
    }

    for window in windows {
      for tab in window.tabs {
        guard let was = before[tab.id] else {
          events.append(ExtensionEvent(.created, tab: tab.id, window: window.id, isPrivate: window.isPrivate))

          continue
        }

        if let change = ExtensionEvent(from: was, to: tab, in: window) { events.append(change) }
      }

      if let active = window.active, old.windows.first(where: { $0.id == window.id })?.active != active {
        events.append(ExtensionEvent(.activated, tab: active, window: window.id, isPrivate: window.isPrivate))
      }
    }

    if let front = windows.first, front.id != old.windows.first?.id {
      events.append(ExtensionEvent(.focused, window: front.id, isPrivate: front.isPrivate))
    }

    return events
  }

  private var places: [Int: Tab] {
    Dictionary(windows.flatMap(\.tabs).map { ($0.id, $0) }) { first, _ in first }
  }
}

public struct ExtensionEvent: Encodable, Equatable, Sendable {
  public enum Name: String, Encodable, Sendable {
    case created = "tabs.onCreated"
    case updated = "tabs.onUpdated"
    case activated = "tabs.onActivated"
    case removed = "tabs.onRemoved"
    case windowCreated = "windows.onCreated"
    case windowRemoved = "windows.onRemoved"
    case focused = "windows.onFocusChanged"
    case clicked = "action.onClicked"
    case command = "commands.onCommand"
  }

  public let event: Name
  public let tab: Int?
  public let window: Int?
  public let status: String?
  public let url: Bool?
  public let title: Bool?
  public let closing: Bool?
  public let command: String?
  public let incognito: Bool

  public init(
    _ event: Name, tab: Int? = nil, window: Int? = nil, status: String? = nil, url: Bool? = nil, title: Bool? = nil,
    closing: Bool? = nil, command: String? = nil, isPrivate: Bool
  ) {
    self.event = event
    self.tab = tab
    self.window = window
    self.status = status
    self.url = url
    self.title = title
    self.closing = closing
    self.command = command
    incognito = isPrivate
  }

  init?(from old: ExtensionLayout.Tab, to new: ExtensionLayout.Tab, in window: ExtensionLayout.Window) {
    let moved = new.url != old.url
    let loads = new.loading != old.loading
    let renamed = new.title != old.title && new.title != nil

    guard moved || loads || renamed else { return nil }

    self.init(
      .updated, tab: new.id, window: window.id, status: loads || moved ? (new.loading ? "loading" : "complete") : nil,
      url: moved ? true : nil, title: renamed ? true : nil, isPrivate: window.isPrivate)
  }
}
