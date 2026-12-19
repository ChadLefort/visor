import VisorKit

protocol AppSurfaces {
  static func arrived(_ needs: Needs)

  static func leave()

  static func signedOut()

  static func update(needs: Needs, dashboard: Dashboard?, client: VisorClient?)

  static func index(_ dashboard: Dashboard)

  static func approved()

  static func wear(icon: String?)

  static func unregister(from client: VisorClient?) async

  #if DEBUG
    static func showDemo()
  #endif
}
