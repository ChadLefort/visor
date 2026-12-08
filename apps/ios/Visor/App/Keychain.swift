import VisorKit

extension KeychainItem {
  // oxlint-disable-next-line visor/comments -- no access group keeps it from the extensions
  /// One of the app's own items, which its extensions can't read.
  nonisolated static func app(_ account: String) -> KeychainItem { KeychainItem(service: "visor", account: account) }
}
