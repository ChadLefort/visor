import Foundation
import LocalAuthentication
import OSLog
import Security
import VisorKit

/// The app's own Keychain items: the Face ID-protected owner password and device-only items
/// (username and 2FA trusted-device cookie) used for seamless session renewal.
enum Keychain {
  enum Protection {
    /// Requires Face ID / passcode presence on this device.
    case biometry
    /// Device-only without biometric prompts, so reading during sign-in or renewal never asks twice.
    case afterFirstUnlockThisDeviceOnly
  }

  private static let service = "visor"
  private static let log = Logger(subsystem: "visor", category: "keychain")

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
    let status = SecItemCopyMatching(query as CFDictionary, &result)

    if status != errSecSuccess && status != errSecItemNotFound {
      log.error("Keychain read failed for \(account, privacy: .public): \(status)")
    }

    return status == errSecSuccess ? result as? Data : nil
  }

  static func write(_ data: Data, for account: String, protection: Protection = .biometry) throws {
    delete(account)

    var item: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: account,
      kSecValueData as String: data,
    ]

    switch protection {
    case .biometry:
      var error: Unmanaged<CFError>?

      guard
        let access = SecAccessControlCreateWithFlags(
          nil, kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly, .userPresence, &error)
      else {
        let status = error.map { OSStatus(CFErrorGetCode($0.takeRetainedValue())) } ?? errSecParam

        log.error("Keychain access control creation failed for \(account, privacy: .public): \(status)")
        throw KeychainRefused(status: status)
      }

      item[kSecAttrAccessControl as String] = access
    case .afterFirstUnlockThisDeviceOnly:
      item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    }

    let status = SecItemAdd(item as CFDictionary, nil)

    guard status == errSecSuccess else {
      log.error("Keychain write failed for \(account, privacy: .public): \(status)")
      throw KeychainRefused(status: status)
    }
  }

  static func delete(_ account: String) {
    let status = SecItemDelete(
      [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: service,
        kSecAttrAccount as String: account,
      ] as CFDictionary)

    if status != errSecSuccess && status != errSecItemNotFound {
      log.error("Keychain delete failed for \(account, privacy: .public): \(status)")
    }
  }
}
