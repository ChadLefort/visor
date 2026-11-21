import Foundation
import LocalAuthentication
import Security

/// The session cookie and, behind Face ID, the password that signs in again when it expires.
enum Keychain {
  private static let service = "visor"

  static func read(_ account: String, prompt: String? = nil) -> Data? {
    var query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: account,
      kSecReturnData as String: true,
    ]

    if let prompt {
      let context = LAContext()

      context.localizedReason = prompt
      query[kSecUseAuthenticationContext as String] = context
    }

    var result: AnyObject?

    guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess else { return nil }

    return result as? Data
  }

  struct Refused: LocalizedError {
    let status: OSStatus

    var errorDescription: String? { "The Keychain didn't keep the sign-in (\(status))." }
  }

  /// Saves a value; `protected` ones need Face ID or the passcode to read.
  static func write(_ data: Data, for account: String, protected: Bool = false) throws {
    delete(account)

    var item: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: account,
      kSecValueData as String: data,
    ]

    if protected,
      let access = SecAccessControlCreateWithFlags(
        nil, kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly, .userPresence, nil)
    {
      item[kSecAttrAccessControl as String] = access
    } else {
      item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
    }

    let status = SecItemAdd(item as CFDictionary, nil)

    guard status == errSecSuccess else { throw Refused(status: status) }
  }

  static func delete(_ account: String) {
    SecItemDelete(
      [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: service,
        kSecAttrAccount as String: account,
      ] as CFDictionary)
  }
}
