import VisorKit

extension AppModel {
  // oxlint-disable-next-line visor/comments -- a TabView whose selected tab is missing shows its first one
  /// Whether a pane was left on a place the Visor hasn't said it has yet, which would show Home until it did.
  func comingBack(to place: Place) -> Bool {
    #if os(iOS)
      panes.panes.count > 1 && panes.panes.contains { $0.place == place }
    #else
      false
    #endif
  }
}
