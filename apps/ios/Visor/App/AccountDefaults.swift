import Foundation

enum AccountDefaults {
  private static let prefix = "account."

  static func key(_ name: String) -> String { prefix + name }

  static func forget() {
    for key in UserDefaults.standard.dictionaryRepresentation().keys where key.hasPrefix(prefix) {
      UserDefaults.standard.removeObject(forKey: key)
    }
  }
}
