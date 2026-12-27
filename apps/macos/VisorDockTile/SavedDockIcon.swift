import Foundation

struct SavedDockIcon {
  private static let key = "dockIcon"

  let app: String

  var changed: Notification.Name { Notification.Name("\(app).dock-icon-changed") }

  var picture: Data? { CFPreferencesCopyAppValue(Self.key as CFString, app as CFString) as? Data }

  func save(_ picture: Data?) {
    guard picture != self.picture else { return }

    CFPreferencesSetAppValue(Self.key as CFString, picture as CFData?, app as CFString)
    CFPreferencesAppSynchronize(app as CFString)
    DistributedNotificationCenter.default().postNotificationName(changed, object: nil, deliverImmediately: true)
  }
}
