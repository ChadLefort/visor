import Observation
import SwiftUI
import VisorKit

struct PaneTitle: Equatable {
  var title: String
  var subtitle: String?
}

struct PaneValues {
  var conversationKeys: ConversationKeys?
  var gitKeys: GitKeys?
  var pageHistory: PageHistory?
  var diffKeys: DiffKeys?
}

@Observable
final class PaneModel: Identifiable {
  enum Showing {
    case empty, newChat, page
    case terminal(TerminalPaneModel)
    case rex(RexWindowPaneModel)
    case browser(BrowserPaneModel)
    case tools(BrowserToolsModel)
    case device(DevicePaneModel)
    case vmDesktop(VmDesktopPaneModel)
  }

  struct Origin {
    let pane: PaneID
    let side: PaneSide
    var before: PaneWorkspace?
  }

  struct Held {
    let face: PaneFace
    let tab: String
  }

  let id: PaneID
  let navigation: Navigation
  let history: History
  let conversations = PaneConversations()
  private(set) var showing: Showing
  var origin: Origin?
  var choosing = false
  var replacing = false
  private(set) var arriving = false
  var waiting = false
  private(set) var held: Held?
  private var landed: History.Spot?
  @ObservationIgnored private var watches = 0
  var gone: String?
  var composing: NewChatRequest?
  var companion: PaneID?
  private(set) var values = PaneValues()
  private var titles: [Int: Published] = [:]
  private var lastTitle: (spot: History.Spot, title: String)?
  private var owners: [PartialKeyPath<PaneValues>: UUID] = [:]

  private struct Published {
    let title: PaneTitle
    let page: UUID
  }

  init(id: PaneID = PaneID(), navigation: Navigation = Navigation(), showing: Showing) {
    self.id = id
    self.navigation = navigation
    history = History(navigation)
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
    case .rex(let machine, let session, let window):
      self.init(id: id, showing: .rex(RexWindowPaneModel(machine: machine, session: session, window: window)))
    case .browser(let conversation, let isGeneral, let urls, let active):
      self.init(
        id: id,
        showing: .browser(
          BrowserPaneModel(conversation: conversation, isGeneral: isGeneral ?? false, urls: urls, active: active)))
    case .device(let conversation, let deviceId):
      self.init(id: id, showing: .device(DevicePaneModel(conversation: conversation, deviceId: deviceId)))
    case .vmDesktop(let folder, let name):
      self.init(id: id, showing: .vmDesktop(VmDesktopPaneModel(folder: folder, name: name)))
    case .page(let place, let paths):
      let navigation = Navigation()
      let place = Place(rawValue: place) ?? .home

      navigation.tab = place
      navigation.paths[place] = paths.compactMap(PaneRoutes.route)
      self.init(id: id, navigation: navigation, showing: .page)
    }
  }

  var picking: Bool {
    if case .empty = showing { true } else { replacing || arriving }
  }

  var isPage: Bool {
    if case .page = showing { true } else { false }
  }

  var showsLiveTerminal: Bool {
    switch showing {
    case .terminal(let terminal):
      !terminal.showsChat
        && (terminal.activity == .live || terminal.activity == .starting || terminal.activity == .reconnecting)
    case .rex(let rex): rex.showsLiveTerminal
    default: false
    }
  }

  private var staysTerminal: Bool {
    switch showing {
    case .terminal, .rex: !picking
    default: false
    }
  }

  var loneTerminal: TerminalPaneModel? {
    switch showing {
    case .terminal(let terminal): terminal
    case .rex(let rex): rex.loneTerminal
    default: nil
    }
  }

  var rexWindow: RexWindowPaneModel? {
    if case .rex(let rex) = showing { rex } else { nil }
  }

  var browserPane: BrowserPaneModel? {
    if case .browser(let browser) = showing { browser } else { nil }
  }

  var tools: BrowserToolsModel? {
    if case .tools(let tools) = showing { tools } else { nil }
  }

  var devicePane: DevicePaneModel? {
    if case .device(let device) = showing { device } else { nil }
  }

  var linkedConversation: String? {
    switch showing {
    case .browser(let browser): browser.conversation
    case .device(let device): device.conversation
    default: nil
    }
  }

  var content: PaneContent? {
    switch showing {
    case .tools: return nil
    case .empty: return .empty
    case .newChat: return .newChat
    case .terminal(let terminal): return terminal.stored ?? .empty
    case .rex(let rex): return rex.stored
    case .browser(let browser): return browser.stored
    case .device(let device): return device.stored
    case .vmDesktop(let desktop): return desktop.stored
    case .page:
      let stack = navigation.paths[navigation.tab] ?? []
      let file = navigation.tab == .code && stack.isEmpty ? CodeSession.file(in: id) : nil
      let place = stack.first.flatMap(Place.init(root:))
      let above = place == nil ? stack : Array(stack.dropFirst())
      let pages = (file.map { [$0] } ?? above).map(PaneRoutes.path).prefix { $0 != nil }

      return .page(place: (place ?? navigation.tab).rawValue, paths: pages.compactMap(\.self))
    }
  }

  func show(_ routes: [Route], among tabs: [Place]) {
    navigation.show(routes, among: tabs)
    turnToPage()
  }

  func show(_ terminal: TerminalPaneModel) { turn(to: .terminal(terminal)) }

  func show(_ rex: RexWindowPaneModel) { turn(to: .rex(rex)) }

  func show(_ browser: BrowserPaneModel) { turn(to: .browser(browser)) }

  func show(_ tools: BrowserToolsModel) { turn(to: .tools(tools)) }

  func show(_ device: DevicePaneModel) { turn(to: .device(device)) }

  func show(_ desktop: VmDesktopPaneModel) { turn(to: .vmDesktop(desktop)) }

  func showPicker() { turn(to: .empty) }

  func showNewChat() {
    turn(to: .newChat)
    composing = NewChatRequest()
  }

  @discardableResult
  func end() -> Task<Void, Never>? {
    switch showing {
    case .terminal(let terminal): return terminal.end()
    case .rex(let rex):
      rex.detach()
      return nil
    case .browser(let browser):
      browser.end()
      return nil
    case .tools(let tools):
      tools.end()
      return nil
    case .vmDesktop(let desktop):
      desktop.end()
      return nil
    default: return nil
    }
  }

  var shellID: String? {
    if case .terminal(let terminal) = showing { terminal.shellID } else { nil }
  }

  func detach() {
    switch showing {
    case .terminal(let terminal): terminal.detach()
    case .rex(let rex): rex.detach()
    case .tools(let tools): tools.end()
    case .browser(let browser): browser.detach()
    case .vmDesktop(let desktop): desktop.disconnect()
    case .empty, .newChat, .page, .device: break
    }
  }

  func publish(_ title: PaneTitle, at depth: Int, by page: UUID) {
    titles[depth] = Published(title: title, page: page)

    if depth == spot.path.count { lastTitle = (spot, title.title) }
  }

  // oxlint-disable-next-line visor/comments -- a page leaves the view tree while its tab isn't showing
  /// What the top page last called itself, which outlives the page while its tab is hidden, as long as the pane
  /// still shows that page.
  var steadyTitle: String? { lastTitle.flatMap { $0.spot == spot ? $0.title : nil } }

  private var spot: History.Spot { History.Spot(place: navigation.tab, path: navigation.paths[navigation.tab] ?? []) }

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

  // oxlint-disable-next-line visor/comments -- SwiftUI draws a page a pass or more after it was asked for
  /// Whether the content has something of its own to show, so the picker over it can go.
  var settled: Bool {
    switch showing {
    case .page: landed == spot
    case .terminal(let terminal): terminal.activity != .starting
    case .rex(let rex): rex.settled
    case .browser(let browser): browser.session.shown?.drawing != true
    case .empty, .newChat, .tools, .device, .vmDesktop: true
    }
  }

  func land(on place: Place, _ path: [Route]) { landed = History.Spot(place: place, path: path) }

  // oxlint-disable-next-line visor/comments -- Observation tells of a navigation change only in a later pass, after SwiftUI has drawn
  /// Runs a choice from the picker and turns to the page it went to in the same pass, so what the pane held before is
  /// never drawn again.
  func take(_ choice: () -> Void, calling name: Held) {
    let before = Shown(navigation)
    let turned = watches

    choice()

    defer { held = arriving ? name : nil }

    guard watches == turned, Shown(navigation) != before else { return }

    if isPage { arriving = !settled } else { turnToPage() }
  }

  private func turn(to next: Showing) {
    let picked = picking

    end()
    showing = next

    if picked, !settled { arriving = true } else { settle() }

    switch next {
    case .terminal, .rex:
      navigation.tab = .home
      navigation.paths = [:]
    default: break
    }

    watch()
  }

  func settle() {
    arriving = false
    held = nil
    origin = nil
    choosing = false
    replacing = false
    gone = nil
    composing = nil
    companion = nil
  }

  func move(_ direction: HistoryDirection, among tabs: [Place]) -> History.Move? {
    guard !staysTerminal else { return nil }

    let page = values.pageHistory

    if direction == .back, browserPane != nil, page?.canGoBack != true, let covered = history.current {
      return History.Move(pictures: nil) { [self] in
        history.show(covered)
        turnToPage()
      }
    }

    return history.move(direction, page: page, among: tabs)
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
  /// The sidebar, rail and palette go somewhere by showing it in the focused pane. An empty pane becomes that page,
  /// and a terminal stays, so the page opens elsewhere. A write that shows nothing new doesn't count: the one-page
  /// window's stack clears its path as it goes, which lands here when the window has just been split.
  private func watch() {
    watches += 1

    guard !isPage else { return }

    let watch = watches
    let before = Shown(navigation)

    withObservationTracking {
      _ = navigation.tab
      _ = navigation.paths
      _ = navigation.shows
    } onChange: { [weak self] in
      Task { @MainActor in
        guard let self, self.watches == watch else { return }

        if Shown(self.navigation) == before {
          self.watch()
        } else if self.staysTerminal {
          let asked = self.navigation.spot(among: PaneStore.shared.app.tabs)

          self.navigation.tab = before.tab
          self.navigation.paths = before.pages
          self.watch()
          PaneStore.shared.open(asked)
        } else {
          self.turnToPage()
        }
      }
    }
  }
}
