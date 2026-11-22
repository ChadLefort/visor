import Observation
import SwiftUI
import VisorKit

/// Which places are tabs, kept on this iPhone, and the slide-out, which follows the web's rail.
@Observable
final class PlaceStore {
  static let shared = PlaceStore()
  static let defaultTabs: [Place] = [.chats, .work, .terminal]
  /// Beside Home, which is always the first.
  static let tabLimit = 3

  private(set) var tabs: [Place]
  /// The slide-out's order once the owner has moved a place in Settings, Navigation.
  private(set) var order: [Place]?

  init() {
    tabs =
      UserDefaults.standard.stringArray(forKey: AppPreferences.tabPlaces).map {
        Array($0.compactMap(Place.init).filter { $0 != .home }.prefix(Self.tabLimit))
      } ?? Self.defaultTabs
    order = UserDefaults.standard.stringArray(forKey: AppPreferences.slideOutOrder)?.compactMap(Place.init)
  }

  /// The tab bar: Home, then the picked tabs that can be reached.
  func bar(_ reachable: (Place) -> Bool) -> [Place] { [.home] + tabs.filter(reachable) }

  /// The places that aren't tabs, in the owner's order: the one set in Settings, Navigation, or the web
  /// rail's until then.
  func arranged(_ rail: Dashboard.Sidebar?, shown: (String) -> Bool = { _ in true }) -> [Place] {
    let places = Place.railOrder(Rail.groups(rail?.order, shown: shown).flatMap(\.self))
    let rest = places.filter { $0 != .home && !tabs.contains($0) }

    guard let order else { return rest }

    return rest.enumerated().sorted {
      (order.firstIndex(of: $0.element) ?? .max, $0.offset) < (order.firstIndex(of: $1.element) ?? .max, $1.offset)
    }.map(\.element)
  }

  /// The slide-out: the places that can be reached and aren't tabs. Needs you isn't listed: the count
  /// above the list opens it.
  func slideOut(_ rail: Dashboard.Sidebar?, reachable: (Place) -> Bool) -> [Place] {
    arranged(rail) { Place(view: $0).map(reachable) ?? false }
  }

  /// Keeps the slide-out in the order `listed` shows once a place in it moves.
  func moveSlideOut(_ listed: [Place], from source: IndexSet, to destination: Int) {
    var moved = listed

    moved.move(fromOffsets: source, toOffset: destination)
    order = moved
    UserDefaults.standard.set(moved.map(\.rawValue), forKey: AppPreferences.slideOutOrder)
  }

  func moveTabs(from source: IndexSet, to destination: Int) {
    tabs.move(fromOffsets: source, toOffset: destination)
    saveTabs()
  }

  /// Back to the slide-out.
  func removeTabs(at offsets: IndexSet) {
    tabs.remove(atOffsets: offsets)
    saveTabs()
  }

  /// Into the tab bar, in the last tab's place once it's full.
  func addTab(_ place: Place) {
    guard place != .home, !tabs.contains(place) else { return }

    if tabs.count >= Self.tabLimit { tabs.removeLast() }

    tabs.append(place)
    saveTabs()
  }

  func reset() {
    tabs = Self.defaultTabs
    order = nil
    UserDefaults.standard.removeObject(forKey: AppPreferences.tabPlaces)
    UserDefaults.standard.removeObject(forKey: AppPreferences.slideOutOrder)
  }

  private func saveTabs() {
    UserDefaults.standard.set(tabs.map(\.rawValue), forKey: AppPreferences.tabPlaces)
  }
}
