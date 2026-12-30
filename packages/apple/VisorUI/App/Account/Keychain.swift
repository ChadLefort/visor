import Foundation
import VisorKit

extension KeychainItem {
  // oxlint-disable-next-line visor/comments -- without an access group, the app's extensions can't read it
  nonisolated static func app(_ account: String) -> KeychainItem { KeychainItem(service: service, account: account) }

  // oxlint-disable-next-line visor/comments -- every Mac build shares the login keychain whatever its bundle id, so the bench's build names a service of its own in Bench.xcconfig
  nonisolated private static let service =
    (Bundle.main.object(forInfoDictionaryKey: "VisorKeychainService") as? String).flatMap { $0.isEmpty ? nil : $0 }
    ?? "visor"
}
