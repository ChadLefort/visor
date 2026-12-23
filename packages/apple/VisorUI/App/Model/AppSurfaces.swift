import VisorKit

/// What each app shows outside its windows. Its `Surfaces` says only what it has.
@MainActor
protocol AppSurfaces {
  // swiftlint:disable:next unused_declaration - called on each app's own Surfaces, which the analyzer misses
  static func update(needs: Needs, dashboard: Dashboard?, client: VisorClient?)
  // swiftlint:disable:next unused_declaration - called on each app's own Surfaces, which the analyzer misses
  static func arrived(_ needs: Needs)
  // swiftlint:disable:next unused_declaration - called on each app's own Surfaces, which the analyzer misses
  static func index(_ dashboard: Dashboard)
  // swiftlint:disable:next unused_declaration - called on each app's own Surfaces, which the analyzer misses
  static func approved()
  // swiftlint:disable:next unused_declaration - called on each app's own Surfaces, which the analyzer misses
  static func wear(icon: String?)
  // swiftlint:disable:next unused_declaration - called on each app's own Surfaces, which the analyzer misses
  static func leave()
  // swiftlint:disable:next unused_declaration - called on each app's own Surfaces, which the analyzer misses
  static func signedOut()
  // swiftlint:disable:next unused_declaration - called on each app's own Surfaces, which the analyzer misses
  static func unregister(from client: VisorClient?) async
  #if DEBUG
    // swiftlint:disable:next unused_declaration - called on each app's own Surfaces, which the analyzer misses
    static func showDemo()
  #endif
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
