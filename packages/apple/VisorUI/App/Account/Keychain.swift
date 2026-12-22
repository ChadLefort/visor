import Foundation
import VisorKit

extension KeychainItem {
  // oxlint-disable-next-line visor/comments -- no access group keeps it from the extensions
  /// One of the app's own items, which its extensions can't read.
  nonisolated static func app(_ account: String) -> KeychainItem { KeychainItem(service: service, account: account) }

  // oxlint-disable-next-line visor/comments -- macOS shares the login keychain across bundle ids
  // A Mac keeps these in the login keychain, which every build shares whatever its bundle id, so the bench's build
  // names a service of its own in Bench.xcconfig and leaves the owner's sign-in alone.
  nonisolated private static let service =
    (Bundle.main.object(forInfoDictionaryKey: "VisorKeychainService") as? String).flatMap { $0.isEmpty ? nil : $0 }
    ?? "visor"
}
