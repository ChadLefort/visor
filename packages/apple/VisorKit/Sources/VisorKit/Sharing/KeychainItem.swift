import Foundation
import LocalAuthentication
import OSLog
import Security

// oxlint-disable-next-line visor/comments -- Keychain access groups share items with app extensions
/// An item with an access group is shared with the app's extensions; one without stays the app's own.
public struct KeychainItem: Sendable {
  public enum Protection: Sendable {
    case biometry
    /// Device-only without biometric prompts, so reading during sign-in or renewal never asks twice.
    case afterFirstUnlockThisDeviceOnly
  }

  public let service: String
  public let account: String
  public let group: String?

  private static let log = Log.keychain

  public init(service: String, account: String, group: String? = nil) {
    self.service = service
    self.account = account
    self.group = group
  }

  static func shared(_ account: String, group: String) -> KeychainItem {
    KeychainItem(service: "visor.shared", account: account, group: group)
  }

  public func read(prompt: String? = nil) -> Data? {
    var query = self.query

    query[kSecReturnData as String] = true

    if let prompt {
      let context = LAContext()

      context.localizedReason = prompt
      query[kSecUseAuthenticationContext as String] = context
    }

    var result: AnyObject?
    let status = SecItemCopyMatching(query as CFDictionary, &result)

    if status != errSecSuccess && status != errSecItemNotFound {
      if status == errSecUserCanceled {
        Self.log.info("Keychain read cancelled for \(account, privacy: .public)")
      } else {
        Diagnostics.recordFailure(
          category: .keychain, area: account, kind: "OSStatus(\(status))", code: Int(status),
          message: "Keychain read failed for \(account): \(status)")
      }
    }

    return status == errSecSuccess ? result as? Data : nil
  }

  public func write(_ data: Data, protection: Protection) throws {
    delete()

    var item = query

    item[kSecValueData as String] = data

    switch protection {
    case .biometry:
      var error: Unmanaged<CFError>?

      guard
        let access = SecAccessControlCreateWithFlags(
          nil, kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly, .userPresence, &error)
      else {
        let status = error.map { OSStatus(CFErrorGetCode($0.takeRetainedValue())) } ?? errSecParam

        Diagnostics.recordFailure(
          category: .keychain, area: account, kind: "OSStatus(\(status))", code: Int(status),
          message: "Keychain access control creation failed for \(account): \(status)")
        throw KeychainRefused(status: status)
      }

      item[kSecAttrAccessControl as String] = access
    case .afterFirstUnlockThisDeviceOnly:
      item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    }

    let status = SecItemAdd(item as CFDictionary, nil)

    guard status == errSecSuccess else {
      Diagnostics.recordFailure(
        category: .keychain, area: account, kind: "OSStatus(\(status))", code: Int(status),
        message: "Keychain write failed for \(account): \(status)")
      throw KeychainRefused(status: status)
    }
  }

  public func delete() {
    let status = SecItemDelete(query as CFDictionary)

    if status != errSecSuccess && status != errSecItemNotFound {
      Diagnostics.recordFailure(
        category: .keychain, area: account, kind: "OSStatus(\(status))", code: Int(status),
        message: "Keychain delete failed for \(account): \(status)")
    }
  }

  private var query: [String: Any] {
    var query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: account,
    ]

    if let group { query[kSecAttrAccessGroup as String] = group }

    return query
  }
}

public struct KeychainRefused: LocalizedError {
  public let status: OSStatus

  public init(status: OSStatus) {
    self.status = status
  }

  public var errorDescription: String? { "The Keychain didn't keep the sign-in (\(status))." }
}
