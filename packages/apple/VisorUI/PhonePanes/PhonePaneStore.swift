#if os(iOS)
  import Observation
  import UIKit
  import VisorKit

  @Observable
  final class PhonePane: Identifiable {
    enum Asking { case empty, again }

    private struct Asked {
      let what: Asking
      let moves: Int
    }

    let id: PaneID
    fileprivate(set) var navigation: Navigation
    var waiting = false
    // oxlint-disable-next-line visor/comments -- NavigationStack builds a page again when its value in the path changes
    /// Where a page has gone since it opened, by what it was opened with, which is what the path keeps.
    var turned: [Route: Route] = [:]
    private var asked: Asked?

    init(id: PaneID = PaneID(), navigation: Navigation = Navigation()) {
      self.id = id
      self.navigation = navigation
    }

    var asking: Asking? {
      get { asked.flatMap { $0.moves == navigation.moves ? $0.what : nil } }
      set { asked = newValue.map { Asked(what: $0, moves: navigation.moves) } }
    }

    var place: Place { navigation.tab }
    var route: Route? { navigation.paths[place]?.last }
    var paths: [Place: [Route]] { navigation.paths.mapValues { $0.map { turned[$0] ?? $0 } } }
  }

  @Observable
  final class PhonePaneMover {
    let pane: PaneID
    let isNew: Bool
    fileprivate(set) var point: CGPoint
    fileprivate(set) var next: PhonePaneLayout?

    var isClosing: Bool { next?.panes.contains(pane) == false }

    fileprivate init(_ pane: PaneID?, at point: CGPoint) {
      self.pane = pane ?? PaneID()
      isNew = pane == nil
      self.point = point
    }
  }

  @Observable
  final class PhonePaneStore {
    struct Kept {
      let layout: PhonePaneLayout
      let pages: [PaneID: Navigation]
    }

    private(set) var layout: PhonePaneLayout
    private(set) var panes: [PhonePane]
    // oxlint-disable-next-line visor/comments -- Observation tells every reader of a property about any write to it
    /// Stored apart from `layout`, so dragging a divider doesn't redraw every page that reads where the app is.
    private(set) var focused: PhonePane
    var window = PhoneWindow()
    var keyboard: Double?
    var dragging = false
    private(set) var mover: PhonePaneMover?
    @ObservationIgnored private(set) var origin: URL?
    @ObservationIgnored private var kept: [URL: Kept] = [:]

    init() {
      let first = PhonePane()

      layout = PhonePaneLayout(pane: first.id)
      panes = [first]
      focused = first
    }

    var frames: PhonePaneFrames {
      let frames = layout.frames(in: window)

      return keyboard.map { frames.typing(in: focused.id, above: $0, window: window) } ?? frames
    }

    var shown: [PaneID] { layout.shown(most: window.most) }
    var several: Bool { shown.count > 1 }
    var canAdd: Bool { layout.canAdd(most: window.most) }
    var waitingCount: Int { layout.waiting(most: window.most).count }
    var covered: [PaneID] { layout.covered }
    var justRestored: Bool { panes.count > 1 && panes.allSatisfy { $0.navigation.moves == 0 } }

    func pane(_ id: PaneID) -> PhonePane? { panes.first { $0.id == id } }

    func pane(showing conversation: String) -> PhonePane? {
      panes.first { $0.route == .conversation(conversation) }
    }

    func others(than id: PaneID) -> [PhonePane] {
      let shown = shown

      return layout.workspace.focusOrder.filter { $0 != id && shown.contains($0) }.compactMap(pane)
    }

    func focusOther(showing conversation: String) -> Bool {
      guard focused.route != .conversation(conversation), let pane = pane(showing: conversation) else { return false }

      pane.asking = nil
      focus(pane.id)

      return true
    }

    func add(_ routes: [Route], among tabs: [Place]) {
      guard canAdd else { return }

      let pane = PhonePane()

      if routes.isEmpty { pane.asking = .empty } else { pane.navigation.show(routes, among: tabs) }

      open(pane) { $0.add(pane.id) }
    }

    private func open(_ pane: PhonePane, _ place: (inout PhonePaneLayout) -> Void) {
      panes.append(pane)
      change(place)
      announce("New pane")
    }

    func pickUp(at point: CGPoint) -> Bool {
      if layout.filled != nil { change { $0.showAll() } }

      let under = frames.panes.first { $0.value.visible && $0.value.frame.contains(point) }?.key

      guard several ? under != nil : canAdd else { return false }

      UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
      mover = PhonePaneMover(several ? under : nil, at: point)
      carry(to: point)

      return true
    }

    func carry(to point: CGPoint) {
      guard let mover else { return }

      let next = layout.dropping(mover.pane, at: point, in: window)

      mover.point = point
      if mover.next != next { mover.next = next }
    }

    func putDown() { mover = nil }

    @discardableResult
    func drop(heading: CGPoint? = nil) -> Bool {
      guard let mover else { return false }

      mover.next = layout.dropping(mover.pane, at: mover.point, heading: heading, in: window)
      self.mover = nil

      guard let next = mover.next else { return false }

      if mover.isClosing {
        close(mover.pane)
      } else if mover.isNew {
        let pane = PhonePane(id: mover.pane)

        pane.asking = .empty
        open(pane) { $0 = next }
      } else {
        change { $0 = next }
        announce("Panes swapped")
      }

      return true
    }

    func focus(_ id: PaneID) { change { $0.focus(id) } }

    func close(_ id: PaneID) {
      let name = name(id)
      var closed = false

      change { closed = $0.close(id) }

      guard closed else { return }

      panes.removeAll { $0.id == id }
      announce("Closed \(name)")
    }

    func closeCovered() {
      let covered = covered
      let closed = covered.count == 1 ? name(covered[0]) : "the other panes"

      change { $0.closeCovered() }
      panes.removeAll { covered.contains($0.id) }
      announce("Closed \(closed)")
    }

    func fill(_ id: PaneID) {
      change { $0.fill(id) }
      announce("\(name(id)) fills the screen")
    }

    func showAll() {
      change { $0.showAll() }
      announce("All panes shown")
    }

    func bringUpWaiting() { change { $0.bringUpWaiting(most: window.most) } }

    func swap(_ gap: PhoneGap) { change { $0.swap(gap) } }

    func resize(_ gap: PhoneGap, to share: Double) { change { $0.resize(gap, to: share) } }

    func ask(_ id: PaneID) {
      guard let pane = pane(id) else { return }

      focus(id)
      if pane.asking == nil { pane.asking = .again }
    }

    func stopAsking(_ id: PaneID) {
      guard let pane = pane(id) else { return }

      if pane.asking == .empty, panes.count > 1 { close(id) } else { pane.asking = nil }
    }

    func switchVisor(from outgoing: URL?, to incoming: URL) {
      if let outgoing { kept[outgoing] = keeping() }

      save()
      origin = incoming
      take(kept[incoming] ?? SavedPhonePanes.read(for: incoming))
    }

    func restore(for origin: URL) {
      guard self.origin != origin else { return }

      self.origin = origin

      if let saved = SavedPhonePanes.read(for: origin) { take(saved) }
    }

    func forget() {
      origin = nil
      kept = [:]
      panes = [focused]
      layout = PhonePaneLayout(pane: focused.id)
      if focused.asking == .empty { focused.asking = nil }
    }

    // oxlint-disable-next-line visor/comments -- several pages building at once would hold up the app's first frame
    /// Builds the restored panes behind the focused one, each in a pass of its own.
    func buildWaiting() async {
      for pane in panes where pane.waiting {
        await Task.yield()
        pane.waiting = false
      }
    }

    #if DEBUG
      func open(_ pages: [[Route]], among tabs: [Place]) {
        let opened = pages.prefix(PaneLimits.shared.foldablePanes).map { routes in
          let pane = PhonePane()

          pane.navigation.show(routes, among: tabs)

          return pane
        }
        let ids = opened.map(\.id)
        let half = (ids.count + 1) / 2
        let halves = [ids.prefix(half), ids.dropFirst(half)].filter { !$0.isEmpty }.map { half in
          PaneNode.split(axis: .row, children: half.map(PaneNode.leaf), shares: half.map { _ in 1 })
        }
        let root = PaneNode.split(axis: .column, children: halves, shares: halves.map { _ in 1 })

        guard let last = opened.last,
          let layout = PaneWorkspace(root: root, focused: last.id).flatMap(PhonePaneLayout.init)
        else { return }

        self.layout = layout
        panes = opened
        focused = last
      }
    #endif

    private func change(_ edit: (inout PhonePaneLayout) -> Void) {
      var next = layout

      edit(&next)

      guard next != layout else { return }

      layout = next

      guard focused.id != next.focused, let pane = pane(next.focused) else { return }

      UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
      focused = pane
    }

    private func keeping() -> Kept {
      let pages = panes.map { pane in
        var paths = pane.paths

        if pane === focused, pane.route == .settings { paths[pane.place]?.removeLast() }

        return (pane.id, Navigation(tab: pane.place, paths: paths))
      }
      let empty = panes.filter { $0.asking == .empty }.map(\.id)

      return Kept(layout: layout.without(empty), pages: Dictionary(uniqueKeysWithValues: pages))
    }

    // oxlint-disable-next-line visor/comments -- a pane whose id changes builds its tab view again
    /// Shows another Visor's panes, or one at Home. The focused pane stays and only turns to other pages, so its tabs
    /// aren't built again, and the rest get ids of their own.
    private func take(_ kept: Kept?) {
      var layout = kept?.layout ?? PhonePaneLayout(pane: focused.id)
      var others: [PhonePane] = []

      for id in layout.panes where id != layout.focused {
        let pane = PhonePane(navigation: kept?.pages[id] ?? Navigation())

        pane.waiting = true
        layout.rename(id, to: pane.id)
        others.append(pane)
      }

      focused.navigation = kept?.pages[layout.focused] ?? Navigation()
      focused.turned = [:]
      focused.asking = nil
      layout.rename(layout.focused, to: focused.id)
      self.layout = layout
      panes = [focused] + others
    }

    private func announce(_ words: String) { UIAccessibility.post(notification: .screenChanged, argument: words) }
  }

  extension AppModel {
    func newPane(_ routes: [Route] = []) {
      if case .conversation(let key)? = routes.last { seen.open(key, in: queries) }

      sidebarOpen = false
      panes.add(routes, among: tabs)
    }
  }

  extension PhonePaneLayout {
    func without(_ panes: [PaneID]) -> PhonePaneLayout {
      panes.reduce(into: self) { _ = $0.close($1) }
    }
  }
#endif
