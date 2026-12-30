import VisorKit

extension AppModel {
  // oxlint-disable-next-line visor/comments -- a TabView whose selected tab is missing shows its first, so Home would show until the Visor says it has the place
  func comingBack(to place: Place) -> Bool {
    #if os(iOS)
      panes.panes.count > 1 && panes.panes.contains { $0.place == place }
    #else
      false
    #endif
  }
}
