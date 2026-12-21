import Foundation

enum PaneInstall {
  private static let key = "paneHostInstall"

  static var id: UUID {
    let defaults = UserDefaults.standard

    if let kept = defaults.string(forKey: key).flatMap(UUID.init(uuidString:)) { return kept }

    let made = UUID()

    defaults.set(made.uuidString, forKey: key)

    return made
  }
}
