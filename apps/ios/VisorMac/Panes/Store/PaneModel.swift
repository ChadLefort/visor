import Observation
import SwiftUI
import VisorKit

struct PaneTitle: Equatable {
  var title: String
  var subtitle: String?
}

struct PaneValues {
  var conversationKeys: ConversationKeys?
  var pageHistory: PageHistory?
}

@Observable
final class PaneModel: Identifiable {
  enum Showing {
    case empty, newChat, page
    case terminal(TerminalPaneModel)
  }

  struct Origin {
    let pane: PaneID
    let side: PaneSide
    var before: PaneWorkspace?
  }

  let id: PaneID
  let navigation: Navigation
  let history = History()
  private(set) var showing: Showing
  var origin: Origin?
  var choosing = false
  var gone: String?
  var composing: NewChatRequest?
  private(set) var values = PaneValues()
  private var titles: [Int: Published] = [:]
  private var owners: [PartialKeyPath<PaneValues>: UUID] = [:]

  private struct Published {
    let title: PaneTitle
    let page: UUID
  }

  init(id: PaneID = PaneID(), navigation: Navigation = Navigation(), showing: Showing) {
    self.id = id
    self.navigation = navigation
    self.showing = showing
    watch()
  }

  convenience init(id: PaneID, content: PaneContent) {
    switch content {
    case .empty:
      self.init(id: id, showing: .empty)
    case .newChat:
      self.init(id: id, showing: .newChat)
    case .terminal(let shell, let folder, let fontSize):
      let terminal = TerminalPaneModel(
        shell: shell.isEmpty ? nil : shell, in: folder.map(PaneShellPlace.folder) ?? .home, fontSize: fontSize)

      self.init(id: id, showing: .terminal(terminal))
    case .page(let place, let paths):
      let navigation = Navigation()
      let place = Place(rawValue: place) ?? .home

      navigation.tab = place
      navigation.paths[place] = paths.compactMap(PaneRoutes.route)
      self.init(id: id, navigation: navigation, showing: .page)
    }
  }

  var isPage: Bool {
    if case .page = showing { true } else { false }
  }

  var content: PaneContent {
    switch showing {
    case .empty: return .empty
    case .newChat: return .newChat
    case .terminal(let terminal): return terminal.stored ?? .empty
    case .page:
      let pages = (navigation.paths[navigation.tab] ?? []).map(PaneRoutes.path).prefix { $0 != nil }

      return .page(place: navigation.tab.rawValue, paths: pages.compactMap(\.self))
    }
  }

  func show(_ routes: [Route], among tabs: [Place]) {
    navigation.show(routes, among: tabs)
    turnToPage()
  }

  func show(_ terminal: TerminalPaneModel) { turn(to: .terminal(terminal)) }

  func showNewChat(_ request: NewChatRequest = NewChatRequest()) {
    turn(to: .newChat)
    composing = request
  }

  @discardableResult
  func end() -> Task<Void, Never>? {
    if case .terminal(let terminal) = showing { terminal.end() } else { nil }
  }

  var shellID: String? {
    if case .terminal(let terminal) = showing { terminal.shellID } else { nil }
  }

  func detach() {
    if case .terminal(let terminal) = showing { terminal.detach() }
  }

  func publish(_ title: PaneTitle, at depth: Int, by page: UUID) { titles[depth] = Published(title: title, page: page) }

  func publish<Value>(_ value: Value, to path: WritableKeyPath<PaneValues, Value?>, by page: UUID) {
    values[keyPath: path] = value
    owners[path] = page
  }

  func retract<Value>(_ path: WritableKeyPath<PaneValues, Value?>, by page: UUID) {
    guard owners[path] == page else { return }

    values[keyPath: path] = nil
    owners[path] = nil
  }

  func retract(at depth: Int, by page: UUID) {
    if titles[depth]?.page == page { titles[depth] = nil }
  }

  func published(at depth: Int) -> PaneTitle? { titles[depth]?.title }

  private func turn(to next: Showing) {
    end()
    origin = nil
    choosing = false
    gone = nil
    composing = nil
    showing = next
    watch()
  }

  private func turnToPage() {
    if !isPage { turn(to: .page) }
  }

  private struct Shown: Equatable {
    let tab: Place
    let pages: [Place: [Route]]
    let shows: Int

    init(_ navigation: Navigation) {
      tab = navigation.tab
      pages = navigation.paths.filter { !$0.value.isEmpty }
      shows = navigation.shows
    }
  }

  // oxlint-disable-next-line visor/comments -- a replaced SwiftUI NavigationStack clears its path binding on the way out
  /// The sidebar, rail and palette go somewhere by showing it in the focused pane, and an empty or terminal pane
  /// becomes that page. A write that shows nothing new doesn't count: the one-page window's stack clears its path
  /// as it goes, which lands here when the window has just been split.
  private func watch() {
    guard !isPage else { return }

    let before = Shown(navigation)

    withObservationTracking {
      _ = navigation.tab
      _ = navigation.paths
      _ = navigation.shows
    } onChange: { [weak self] in
      Task { @MainActor in
        guard let self else { return }

        if Shown(self.navigation) == before { self.watch() } else { self.turnToPage() }
      }
    }
  }
}
