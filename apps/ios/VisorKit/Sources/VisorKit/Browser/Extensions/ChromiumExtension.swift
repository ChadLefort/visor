import CryptoKit
import Foundation

public struct ChromiumExtension: Identifiable, Sendable, Hashable {
  public enum ID: String, Sendable, CaseIterable {
    case ublock = "ublock-origin-lite"
  }

  public enum Damage: Error, Equatable {
    case checksum, archive
  }

  public let id: ID
  public let name: String
  public let summary: String
  public let version: String
  public let licence: String
  public let onByDefault: Bool
  public let address: String
  public let sha256: String

  public static let all = [ublock]

  public static let ublock = ChromiumExtension(
    id: .ublock, name: "uBlock Origin Lite",
    summary: "Blocks ads and trackers. Local addresses and ticket chats are left alone.", version: "2026.1218.1630",
    licence: "GPLv3", onByDefault: true,
    address: "https://github.com/uBlockOrigin/uBOL-home/releases/download/2026.1218.1630/"
      + "uBOLite_2026.1218.1630.chromium.zip",
    sha256: "2d2e82a714af645f79a7701dc145f4a0bbf75f966df007bc3830b123f62b14c7")

  // oxlint-disable-next-line visor/comments -- Google serves extensions as CRX files
  /// The zip inside a download that matches its checksum. A CRX file is a zip behind a signature, whose length is its
  /// third number.
  public func archive(from download: Data) throws(Damage) -> Data {
    let digest = SHA256.hash(data: download).map { String(format: "%02x", $0) }.joined()

    guard digest == sha256 else { throw .checksum }

    let bytes = Data(download)
    let zip = Data("PK".utf8)

    if bytes.starts(with: zip) { return bytes }

    guard bytes.starts(with: Data("Cr24".utf8)), bytes.count > 12 else { throw .archive }

    let signature = bytes[8..<12].reversed().reduce(0) { $0 << 8 | Int($1) }
    let inner = bytes.dropFirst(12 + signature)

    guard inner.starts(with: zip) else { throw .archive }

    return Data(inner)
  }
}
