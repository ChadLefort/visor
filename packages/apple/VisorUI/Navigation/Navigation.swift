import Observation
import VisorKit

@Observable
final class Navigation {
  var tab: Place {
    get { shownTab }
    set {
      guard newValue != shownTab else { return }

      leave()
      Diagnostics.breadcrumb(.navigation, "place", data: ["from": shownTab.rawValue, "to": newValue.rawValue])
      shownTab = newValue
    }
  }
  var paths: [Place: [Route]] {
    get { shownPaths }
    set {
      guard newValue != shownPaths else { return }

      leave()
      shownPaths = newValue
    }
  }
  private(set) var shows = 0
  private(set) var moves = 0
  private var shownTab: Place
  private var shownPaths: [Place: [Route]]
  // oxlint-disable-next-line visor/comments -- Observation tells of a change before the value is stored, and SwiftUI drops the change if a view draws in between
  /// Runs once, before the next change of page is announced, so it may draw the page being left.
  @ObservationIgnored var leaving: (() -> Void)?

  init(tab: Place = .home, paths: [Place: [Route]] = [:]) {
    shownTab = tab
    shownPaths = paths
  }

  func shown(among tabs: [Place]) -> Place { tabs.contains(tab) ? tab : .home }

  func target(of routes: [Route], among tabs: [Place]) -> (place: Place, path: [Route]) {
    guard let root = routes.first else { return (.home, []) }

    if let place = Place(root: root), tabs.contains(place) { return (place, Array(routes.dropFirst())) }

    return (shown(among: tabs), routes)
  }

  func show(_ routes: [Route], among tabs: [Place]) {
    let (place, path) = target(of: routes, among: tabs)

    shows += 1
    moves += 1
    tab = place
    paths[place] = path

    if let last = path.last {
      Diagnostics.breadcrumb(.navigation, "route", data: ["place": place.rawValue, "route": last.diagnosticKind])
    }
  }

  func push(_ route: Route, among tabs: [Place]) { paths[shown(among: tabs), default: []].append(route) }

  private func leave() {
    moves += 1

    let leaving = leaving

    self.leaving = nil
    leaving?()
  }
}
