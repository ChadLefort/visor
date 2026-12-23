import VisorKit

/// What each app shows outside its windows. Its `Surfaces` says only what it has.
@MainActor
protocol AppSurfaces {
  static func update(needs: Needs, dashboard: Dashboard?, client: VisorClient?)
  static func arrived(_ needs: Needs)
  static func index(_ dashboard: Dashboard)
  // swiftlint:disable unused_declaration - called on each app's own Surfaces, which the analyzer doesn't connect
  static func approved()
  static func wear(icon: String?)
  static func leave()
  static func signedOut()
  static func unregister(from client: VisorClient?) async
  #if DEBUG
    static func showDemo()
  #endif
  // swiftlint:enable unused_declaration
}

extension AppSurfaces {
  static func update(needs: Needs, dashboard: Dashboard?, client: VisorClient?) {}
  static func index(_ dashboard: Dashboard) {}
  static func approved() {}
  static func wear(icon: String?) {}
  static func unregister(from client: VisorClient?) async {}
  #if DEBUG
    static func showDemo() {}
  #endif
}
