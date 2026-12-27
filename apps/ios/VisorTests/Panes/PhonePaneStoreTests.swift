import Foundation
import Testing
import VisorKit

@testable import Visor

@Suite(.serialized)
@MainActor
struct PhonePaneStoreTests {
  private let tabs: [Place] = [.home, .chats, .work]
  private let mac = URL(string: "https://panes-mac.local:3141")
  private let studio = URL(string: "https://panes-studio.local:3141")

  private func store() -> PhonePaneStore {
    UserDefaults.standard.removeObject(forKey: AccountDefaults.key("phonePanes"))

    let store = PhonePaneStore()

    store.window = PhoneWindow(size: CGSize(width: 402, height: 874), top: 62, bottom: 34)

    return store
  }

  @Test func aNewPaneOpensOnTopAndTheOldPageStays() throws {
    let store = store()
    let first = store.focused

    first.navigation.show([.conversation("one")], among: tabs)
    store.add([.conversation("two")], among: tabs)

    #expect(store.panes.map(\.id) == [first.id, store.focused.id])
    #expect(store.focused.route == .conversation("two"))
    #expect(first.route == .conversation("one"))
    #expect(store.several && !store.canAdd)
    #expect(store.name(first.id) == "the bottom chat")

    store.add([], among: tabs)
    #expect(store.panes.count == 2)
  }

  @Test func holdingATitleOpensANewPaneWhereItIsLetGo() {
    let store = store()
    let first = store.focused

    #expect(store.pickUp(at: CGPoint(x: 200, y: 80)))
    store.carry(to: CGPoint(x: 200, y: 700))
    store.drop()

    #expect(store.mover == nil)
    #expect(store.layout.panes == [first.id, store.focused.id])
    #expect(store.focused !== first && store.focused.asking == .empty)
  }

  @Test func holdingATitleWithTwoPanesCarriesThatPane() {
    let store = store()
    let first = store.focused

    store.add([.conversation("two")], among: tabs)

    let second = store.focused

    #expect(store.pickUp(at: CGPoint(x: 200, y: 520)))
    #expect(store.mover?.pane == first.id && store.mover?.next == nil)
    store.carry(to: CGPoint(x: 200, y: 80))
    store.drop()

    #expect(store.layout.panes == [first.id, second.id])
    #expect(store.panes.count == 2 && store.focused === first)
  }

  @Test func aPaneThrownOffASideCloses() {
    let store = store()
    let first = store.focused

    store.add([.conversation("two")], among: tabs)

    #expect(store.pickUp(at: CGPoint(x: 200, y: 80)))
    #expect(store.drop(heading: CGPoint(x: 600, y: 80)))
    #expect(store.panes.map(\.id) == [first.id] && store.focused === first && store.mover == nil)
  }

  @Test func aNewPaneLetGoInTheMiddleIsNotOpened() {
    let store = store()

    #expect(store.pickUp(at: CGPoint(x: 200, y: 80)))
    store.carry(to: CGPoint(x: 201, y: 437))
    store.drop()

    #expect(store.panes.count == 1 && store.mover == nil)
  }

  @Test func anEmptyPaneAsksUntilItGoesSomewhere() {
    let store = store()

    store.add([], among: tabs)

    let empty = store.focused

    #expect(empty.asking == .empty)

    empty.navigation.show([], among: tabs)
    #expect(empty.asking == nil, "Home is where an empty pane already is, and picking it still counts")

    store.ask(empty.id)
    #expect(empty.asking == .again)

    store.stopAsking(empty.id)
    #expect(empty.asking == nil && store.panes.count == 2)
  }

  @Test func puttingAwayANewPanesPickerClosesThePane() {
    let store = store()
    let first = store.focused

    store.add([], among: tabs)
    store.stopAsking(store.focused.id)

    #expect(store.panes.map(\.id) == [first.id] && store.focused === first)

    store.add([], among: tabs)
    store.close(first.id)
    store.stopAsking(store.focused.id)

    #expect(store.panes.count == 1 && store.focused.asking == nil)
  }

  @Test func aChatOnTopOfAnotherPaneIsFocusedAndShown() {
    let store = store()
    let first = store.focused

    first.navigation.show([.conversation("one")], among: tabs)
    store.add([.conversation("two")], among: tabs)
    store.fill(store.focused.id)

    #expect(store.focusOther(showing: "one"))
    #expect(store.focused === first && store.layout.filled == first.id)
    #expect(!store.focusOther(showing: "one"))
  }

  @Test func eachVisorKeepsItsPanesAndTheFocusedOneStaysBuilt() throws {
    let store = store()
    let mac = try #require(mac)
    let studio = try #require(studio)

    store.restore(for: mac)
    store.focused.navigation.show([.conversation("one")], among: tabs)
    store.add([.conversation("two"), .settings], among: tabs)

    let focused = store.focused

    store.switchVisor(from: mac, to: studio)
    #expect(store.panes.count == 1 && store.focused === focused)
    #expect(focused.route == nil)

    store.add([.conversation("three")], among: tabs)
    store.switchVisor(from: studio, to: mac)

    let routes = store.layout.panes.map { store.pane($0)?.route }

    #expect(routes == [.conversation("two"), .conversation("one")])
    #expect(store.focused.route == .conversation("two"), "Settings is left behind")

    store.switchVisor(from: mac, to: studio)
    #expect(store.focused.route == .conversation("three") && store.panes.count == 2)
  }

  @Test func aColdStartBringsBackTwoPanesAndNothingForOne() throws {
    let store = store()
    let mac = try #require(mac)

    store.restore(for: mac)
    store.focused.navigation.show([.conversation("one")], among: tabs)
    store.save()
    #expect(store.saved == nil)

    let file = Route.container(systemId: "a", systemName: "a", ref: "b", containerId: nil, name: "c")

    store.add([.servers, .server("rack", "Rack"), file], among: tabs)
    store.save()

    let next = PhonePaneStore()

    next.window = store.window
    next.restore(for: mac)

    let routes = next.layout.panes.map { next.pane($0)?.navigation.paths[.home] ?? [] }

    #expect(routes == [[.servers, .server("rack", "")], [.conversation("one")]])
    #expect(next.layout.focused == next.focused.id && !next.focused.waiting && next.justRestored)
    #expect(next.panes.filter(\.waiting).count == 1)

    next.close(next.focused.id)
    next.save()

    let last = PhonePaneStore()

    last.restore(for: mac)
    #expect(last.panes.count == 1 && last.focused.route == nil)
  }

  @Test func aPageThatWentElsewhereComesBackThere() throws {
    let store = store()
    let mac = try #require(mac)
    let studio = try #require(studio)
    let tab = Route.rexTerminal(session: "main", block: "b1")
    let picked = Route.rexTerminal(session: "main", block: "b2")
    let site = try Route.site(#require(Site.typed("https://aperture.example/")))
    let page = try Route.site(#require(Site.typed("https://aperture.example/chambers?floor=2")))

    store.restore(for: mac)
    store.focused.navigation.show([.terminals, tab], among: tabs)
    store.focused.turned[tab] = picked
    store.add([.sites, site], among: tabs)
    store.focused.turned[site] = page
    #expect(store.focused.route == site, "The page on screen isn't built again")
    store.save()

    let next = PhonePaneStore()

    next.window = store.window
    next.restore(for: mac)

    #expect(next.layout.panes.map { next.pane($0)?.route } == [page, picked])

    store.switchVisor(from: mac, to: studio)
    #expect(store.focused.turned.isEmpty)
    store.switchVisor(from: studio, to: mac)
    #expect(store.layout.panes.map { store.pane($0)?.route } == [page, picked])
  }

  @Test func everySavedPagesPathOpensThatPage() {
    let folder = CodeDirectory(path: "/tmp/test-chambers", name: "test-chambers")
    let routes: [Route] = [
      .todos, .settings, .sites, .needsYou, .conversation("TEST-428"), .terminal("home"),
      .rexTerminal(session: "main", block: "b1"), .directory(folder, changes: true), .directory(folder),
      .editor(folder, "src/login.ts"), .pull("aperture/chambers", 12), .jiraIssue("TEST-428"),
    ]

    for route in routes {
      #expect(PaneRoutes.path(route).flatMap(PaneRoutes.route) == route)
    }
  }
}
