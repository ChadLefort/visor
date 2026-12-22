import CryptoKit
import Foundation

/// The key this phone's own Visor seals its alerts with, which the app gets when it registers for
/// notifications. It's kept in the Keychain under the app group, after first unlock and on this
/// device only, so the notification service can open alerts while the app isn't running.
public struct SharedPushKey: Sendable {
  public let group: String
  private let item: KeychainItem

  public init(group: String) {
    self.init(group: group, account: "push_key")
  }

  private init(group: String, account: String) {
    self.group = group
    item = .shared(account, group: group)
  }

  public static func runKey(group: String) -> SharedPushKey { SharedPushKey(group: group, account: "run_key") }

  public func loadOrMake() -> String? {
    if let saved = load() { return saved }

    let made = SymmetricKey(size: .bits256).withUnsafeBytes { Data($0) }
      .base64EncodedString(options: [.base64URLAlphabet, .omitPaddingCharacter])

    return (try? save(made)) == nil ? nil : made
  }

  public func save(_ key: String) throws {
    try item.write(Data(key.utf8), protection: .afterFirstUnlockThisDeviceOnly)
  }

  public func load() -> String? {
    item.read().flatMap { String(data: $0, encoding: .utf8) }
  }

  public func clear() {
    item.delete()
  }
}
