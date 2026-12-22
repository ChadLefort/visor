import CryptoKit
import Foundation

// oxlint-disable-next-line visor/comments -- how Chromium makes extension ids
/// How Chrome names an extension: half of its public key's SHA-256, written with the letters a to p.
public enum StoreExtension {
  public static let ublock = "ddkjiahejlhfcafbddmgiahcphecmpfh"
  public static let react = "fmkadmapgofadopljbjfkapdkoienihi"

  static func id(of key: Data) -> String { id(Array(SHA256.hash(data: key).prefix(16))) }

  static func id(_ bytes: [UInt8]) -> String {
    bytes.flatMap { [$0 >> 4, $0 & 15] }.map { String(UnicodeScalar(UInt8(ascii: "a") + $0)) }.joined()
  }

  public static func id(at address: URL) -> String? {
    let path = address.pathComponents
    let isStore =
      address.host() == "chromewebstore.google.com"
      || (address.host() == "chrome.google.com" && path.dropFirst().first == "webstore")

    guard isStore, let detail = path.firstIndex(of: "detail") else { return nil }

    return path[detail...].first(where: isID)
  }

  public static func id(typed text: String) -> String? {
    let text = text.trimmingCharacters(in: .whitespacesAndNewlines)

    if isID(text) { return text }

    return URL(string: text.contains("://") ? text : "https://\(text)").flatMap(id(at:))
  }

  private static func isID(_ text: String) -> Bool {
    text.utf8.count == 32 && text.utf8.allSatisfy { (UInt8(ascii: "a")...UInt8(ascii: "p")).contains($0) }
  }
}
