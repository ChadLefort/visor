import Observation
import VisorKit

@Observable
final class Navigation {
  var tab: Place = .home {
    didSet {
      if tab != oldValue {
        Diagnostics.breadcrumb(.navigation, "place", data: ["from": oldValue.rawValue, "to": tab.rawValue])
      }
    }
  }
  var paths: [Place: [Route]] = [:]
  private(set) var shows = 0

  func shown(among tabs: [Place]) -> Place { tabs.contains(tab) ? tab : .home }

  func target(of routes: [Route], among tabs: [Place]) -> (place: Place, path: [Route]) {
    guard let root = routes.first else { return (.home, []) }

    if let place = Place(root: root), tabs.contains(place) { return (place, Array(routes.dropFirst())) }

    return (shown(among: tabs), routes)
  }

  func show(_ routes: [Route], among tabs: [Place]) {
    let (place, path) = target(of: routes, among: tabs)

    shows += 1
    tab = place
    paths[place] = path

    if let last = path.last {
      Diagnostics.breadcrumb(.navigation, "route", data: ["place": place.rawValue, "route": last.diagnosticKind])
    }
  }
}
