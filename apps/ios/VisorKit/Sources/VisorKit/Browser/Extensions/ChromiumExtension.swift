import CryptoKit
import Foundation

public struct ChromiumExtension: Identifiable, Sendable, Hashable {
  public enum ID: String, Sendable, CaseIterable {
    case ublock = "ublock-origin-lite"
    case react = "react-developer-tools"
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

  public static let all = [ublock, react]

  public static let ublock = ChromiumExtension(
    id: .ublock, name: "uBlock Origin Lite",
    summary: "Blocks ads and trackers. Local addresses and ticket chats are left alone.", version: "2026.1218.1630",
    licence: "GPLv3", onByDefault: true,
    address: "https://github.com/uBlockOrigin/uBOL-home/releases/download/2026.1218.1630/"
      + "uBOLite_2026.1218.1630.chromium.zip",
    sha256: "2d2e82a714af645f79a7701dc145f4a0bbf75f966df007bc3830b123f62b14c7")

  public static let react = ChromiumExtension(
    id: .react, name: "React Developer Tools",
    summary: "Adds Components and Profiler to the developer tools, except in ticket chats.", version: "8.0.1",
    licence: "MIT", onByDefault: false,
    address: "https://clients2.googleusercontent.com/crx/blobs/"
      + "AVFY1MNswZvFNmAjQ5tO8bqm8ZWZhJRyLkiY8qO72yJXadsvLGQl63HfBnVy5j4XsMbEbgL6bIa3a_8vy9w9W4QmwtbagVTaNZLywmmbc"
      + "itIIsaMAwJMC4APXRS3QhVXjVAAxlKa5a9RiP3euR8X_-aXYNK1oQZkhu_h/FMKADMAPGOFADOPLJBJFKAPDKOIENIHI_8_0_1_0.crx",
    sha256: "ac9eb0bbedd0679f4578a196d69c982dd1e0ac90fd6399701465e597fc71e00f")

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
