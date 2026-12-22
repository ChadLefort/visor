import CryptoKit
import Foundation

// oxlint-disable-next-line visor/comments -- Chromium names an unpacked extension after its folder
/// Where one extension is unpacked. Chromium derives an extension's id, and so its saved settings, from this path, and
/// reads the files for as long as it runs, so a new release waits beside the old one until the next start.
public struct ExtensionFolder: Sendable {
  private let root: URL
  private let release: String

  private var files: FileManager { .default }
  private var current: URL { root.appending(path: "current", directoryHint: .isDirectory) }
  private var next: URL { root.appending(path: "next", directoryHint: .isDirectory) }

  public init(for item: ChromiumExtension, in support: URL) {
    root = support.appending(path: item.id.rawValue, directoryHint: .isDirectory)
    release = item.sha256
  }

  public var isReady: Bool { holds(release, current) || holds(release, next) }

  public func add(_ archive: Data, unpack: (URL, URL) async throws -> Void) async throws {
    try? files.removeItem(at: mark(of: next))
    try? files.removeItem(at: next)
    try files.createDirectory(at: next, withIntermediateDirectories: true)

    let file = root.appending(path: "download.zip")

    defer { try? files.removeItem(at: file) }

    try archive.write(to: file)
    try await unpack(file, next)

    guard isExtension(next) else { throw ChromiumExtension.Damage.archive }

    try Data(release.utf8).write(to: mark(of: next), options: .atomic)
  }

  public func folderAtStart() throws -> URL? {
    if holds(release, next) {
      try? files.removeItem(at: mark(of: current))
      try? files.removeItem(at: current)
      try files.moveItem(at: next, to: current)
      try files.moveItem(at: mark(of: next), to: mark(of: current))
    }

    return isExtension(current) && files.fileExists(atPath: mark(of: current).path) ? current : nil
  }

  public func distrust() {
    try? files.removeItem(at: mark(of: current))
  }

  // oxlint-disable-next-line visor/comments -- how Chromium names an unpacked extension
  /// The id Chromium gives an unpacked extension: half of its path's SHA-256, written with the letters a to p.
  public static func id(of folder: URL) throws -> String {
    let path = try folder.resourceValues(forKeys: [.canonicalPathKey]).canonicalPath ?? folder.path

    return SHA256.hash(data: Data(path.utf8)).prefix(16)
      .flatMap { [$0 >> 4, $0 & 15] }
      .map { String(UnicodeScalar(UInt8(ascii: "a") + $0)) }
      .joined()
  }

  private func holds(_ release: String, _ folder: URL) -> Bool {
    (try? String(contentsOf: mark(of: folder), encoding: .utf8)) == release && isExtension(folder)
  }

  private func isExtension(_ folder: URL) -> Bool {
    files.fileExists(atPath: folder.appending(path: "manifest.json").path)
  }

  private func mark(of folder: URL) -> URL {
    root.appending(path: "\(folder.lastPathComponent).sha256")
  }
}
