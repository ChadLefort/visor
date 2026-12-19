import VisorKit

final class PlaceStore {
  static let shared = PlaceStore()

  func bar(_ reachable: (Place) -> Bool) -> [Place] {
    Place.allCases.filter(reachable)
  }

  func rail(_ sidebar: Dashboard.Sidebar?, reachable: (Place) -> Bool) -> [[Place]] {
    [[.home]]
      + Rail.groups(sidebar?.order) { Place(view: $0).map(reachable) ?? false }
      .map { $0.compactMap(Place.init(view:)) }
      .filter { !$0.isEmpty }
  }
}
