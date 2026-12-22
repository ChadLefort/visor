import Foundation

// oxlint-disable-next-line visor/comments -- Chromium loads an unpacked extension's files from disk as it needs them
/// Where one extension is unpacked. Chromium reads the files for as long as it runs, so a new version waits beside the
/// one in use.
public struct ExtensionFolder: Sendable {
  private let root: URL

  private var files: FileManager { .default }
  private var download: URL { root.appending(path: "download", directoryHint: .isDirectory) }
  private var next: URL { root.appending(path: "next", directoryHint: .isDirectory) }
  private var now: URL { root.appending(path: "current", directoryHint: .isDirectory) }

  public init(of id: String, in support: URL) { root = support.appending(path: id, directoryHint: .isDirectory) }

  public var current: UnpackedExtension? { UnpackedExtension(in: now) }
  public var waiting: UnpackedExtension? { UnpackedExtension(in: next) }

  public var extra: ExtensionAccess? {
    guard let current, let waiting else { return nil }

    return waiting.manifest.access.beyond(current.manifest.access)
  }

  @discardableResult
  public func unpack(
    _ package: StorePackage, with unpack: (URL, URL) async throws -> Void
  ) async throws -> ExtensionManifest {
    try? files.removeItem(at: download)
    try files.createDirectory(at: download, withIntermediateDirectories: true)

    let archive = root.appending(path: "download.zip")

    defer { try? files.removeItem(at: archive) }

    try package.archive.write(to: archive)
    try await unpack(archive, download)

    let manifest = download.appending(path: "manifest.json")

    guard let store = try? Data(contentsOf: manifest) else { throw StorePackage.Damage.format }

    try StoreManifest.ours(store, key: package.key).write(to: manifest, options: .atomic)

    return try ExtensionManifest(json: store)
  }

  public var downloaded: UnpackedExtension? { UnpackedExtension(in: download) }

  public func useDownload() throws {
    try? files.removeItem(at: next)
    try move(download, to: now)
  }

  public func keepDownloadWaiting() throws { try move(download, to: next) }
  public func useWaiting() throws { try move(next, to: now) }

  public func delete() { try? files.removeItem(at: root) }

  private func move(_ from: URL, to place: URL) throws {
    try? files.removeItem(at: place)
    try files.moveItem(at: from, to: place)
  }
}
