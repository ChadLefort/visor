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

  func show(_ routes: [Route], among tabs: [Place]) {
    shows += 1

    guard let root = routes.first else {
      tab = .home
      paths[.home] = []

      return
    }

    if let place = Place(root: root), tabs.contains(place) {
      let rest = Array(routes.dropFirst())

      tab = place
      paths[place] = rest

      if let last = rest.last {
        Diagnostics.breadcrumb(.navigation, "route", data: ["place": place.rawValue, "route": last.diagnosticKind])
      }
    } else {
      let place = shown(among: tabs)

      paths[place] = routes

      if let last = routes.last {
        Diagnostics.breadcrumb(.navigation, "route", data: ["place": place.rawValue, "route": last.diagnosticKind])
      }
    }
  }
}
