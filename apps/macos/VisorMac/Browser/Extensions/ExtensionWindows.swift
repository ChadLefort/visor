import AppKit
import VisorKit

@Observable
final class ExtensionWindows {
  static let shared = ExtensionWindows()

  private struct Held {
    weak var session: BrowserSession?
    let number: Int
  }

  private var held: [Held] = []
  private var numbers: [BrowserTab.ID: Int] = [:]
  @ObservationIgnored private var added = 0

  private init() {}

  func add(_ session: BrowserSession) {
    added += 1
    held.removeAll { $0.session == nil }
    held.append(Held(session: session, number: added))
  }

  func use(_ session: BrowserSession) {
    guard let at = held.firstIndex(where: { $0.session === session }), at > 0 else { return }

    held.insert(held.remove(at: at), at: 0)
  }

  var layout: ExtensionLayout {
    ExtensionLayout(
      windows: held.compactMap { item in
        guard let session = item.session else { return nil }

        let tabs = session.tabs.compactMap { tab in
          numbers[tab.id].map {
            ExtensionLayout.Tab(id: $0, url: tab.address?.absoluteString, title: tab.title, loading: tab.loading)
          }
        }

        guard !tabs.isEmpty else { return nil }

        let size = session.shown?.hosts.page.bounds.size ?? .zero

        return ExtensionLayout.Window(
          id: item.number, isPrivate: session.tabs.contains(where: \.isPrivate), width: Int(size.width),
          height: Int(size.height), tabs: tabs, active: session.shown.flatMap { numbers[$0.id] })
      })
  }

  var unnumbered: [BrowserTab] {
    held.compactMap(\.session).flatMap(\.tabs).filter { $0.browserReady && numbers[$0.id] == nil }
  }

  func number(_ tab: BrowserTab, as id: Int) { numbers[tab.id] = id }

  func number(of tab: BrowserTab) -> Int? { numbers[tab.id] }

  func tab(_ number: Int) throws -> (session: BrowserSession, tab: BrowserTab) {
    for session in held.compactMap(\.session) {
      if let tab = session.tabs.first(where: { numbers[$0.id] == number }) { return (session, tab) }
    }

    throw CDPError.commandFailed("No tab with id: \(number).")
  }

  func session(_ window: Int?) throws -> BrowserSession {
    let open = held.first { item in
      item.session?.tabs.isEmpty == false && (window == nil || item.number == window)
    }

    guard let session = open?.session else { throw CDPError.commandFailed("No window with id: \(window ?? -1).") }

    return session
  }

  func open(_ address: URL?, in window: Int?, active: Bool) throws -> BrowserTab {
    guard let client = AppModel.shared.homeClient else { throw CDPError.unavailable }

    let session = try session(window)
    let shown = session.shown
    let tab = session.add(BrowserReach(client: client, linkedHosts: AppModel.shared.group.hosts), url: address)

    if !active, let shown { session.select(shown.id) }

    return tab
  }

  func select(_ number: Int) throws {
    let (session, tab) = try tab(number)

    session.select(tab.id)
  }

  func close(_ numbers: [Int]) throws {
    for number in numbers {
      let (session, tab) = try tab(number)

      session.close(tab.id)
    }
  }

  func focus(_ window: Int) throws {
    let session = try session(window)

    use(session)

    let store = PaneStore.shared

    if let pane = store.models.values.first(where: { $0.browserPane?.session === session }) { store.focusPane(pane.id) }
  }
}
