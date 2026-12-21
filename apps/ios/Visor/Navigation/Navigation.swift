import Observation

@Observable
final class Navigation {
  var tab: Place = .home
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
      tab = place
      paths[place] = Array(routes.dropFirst())
    } else {
      paths[shown(among: tabs)] = routes
    }
  }
}
