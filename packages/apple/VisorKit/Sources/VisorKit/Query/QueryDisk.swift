import CryptoKit
import Foundation

// oxlint-disable-next-line visor/comments -- the system may empty the Caches folder whenever it needs the space
// Answers kept in Caches, one folder per Visor and owner, so a screen opened after launch draws what it showed last time.
public actor QueryDisk {
  static let limit = 64 << 20
  static let room = 48 << 20

  private let server: URL
  private var owner: String?
  private var known = false
  private var waiting: [String: Data] = [:]
  private var trimmed = false

  public init(folder: URL) { server = folder }

  private var marker: URL { server.appending(path: "owner", directoryHint: .notDirectory) }

  private var folder: URL? {
    if !known {
      known = true
      owner = try? String(contentsOf: marker, encoding: .utf8)
    }

    return owner.map { server.appending(path: $0, directoryHint: .isDirectory) }
  }

  // oxlint-disable-next-line visor/comments -- outside the sandbox, Caches is shared by every app of the user
  // The bundle's folder keeps the Mac app's answers apart from other apps'.
  private static var root: URL? {
    FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first?
      .appending(path: Bundle.main.bundleIdentifier ?? "Visor", directoryHint: .isDirectory)
      .appending(path: "Queries", directoryHint: .isDirectory)
  }

  public static func caches(for origin: URL) -> QueryDisk? {
    let name = String(origin.absoluteString.map { $0.isLetter || $0.isNumber ? $0 : "-" })

    return root.map { QueryDisk(folder: $0.appending(path: name, directoryHint: .isDirectory)) }
  }

  public static func forgetAll() async {
    guard let root else { return }

    await Task.detached(priority: .utility) { try? FileManager.default.removeItem(at: root) }.value
  }

  func read<Value: Sendable>(_ key: QueryKey, _ decode: @Sendable (Data) throws -> Value) -> Value? {
    guard let folder, let data = try? Data(contentsOf: file(key.fileName, in: folder)) else { return nil }

    return try? decode(data)
  }

  func write(_ data: Data, for key: QueryKey) {
    guard let folder else {
      waiting[key.fileName] = data

      return
    }

    store(data, as: key.fileName, in: folder)
  }

  func remove(group: String) {
    waiting = waiting.filter { !$0.key.hasPrefix(group) }

    guard let folder else { return }

    let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []

    for file in files where file.lastPathComponent.hasPrefix(group) { try? FileManager.default.removeItem(at: file) }
  }

  func claim(_ user: String) -> Bool {
    let name = SHA256.hash(data: Data(user.utf8)).hex
    let assumed = folder

    owner = name

    let folder = server.appending(path: name, directoryHint: .isDirectory)

    if assumed != folder {
      let others = (try? FileManager.default.contentsOfDirectory(at: server, includingPropertiesForKeys: nil)) ?? []

      for other in others where other.lastPathComponent != name { try? FileManager.default.removeItem(at: other) }

      try? FileManager.default.createDirectory(at: server, withIntermediateDirectories: true)
      try? Data(name.utf8).write(to: marker, options: [.atomic, .completeFileProtection])
    }

    for (file, data) in waiting { store(data, as: file, in: folder) }

    waiting = [:]

    return assumed != nil && assumed != folder
  }

  func wipe() {
    waiting = [:]
    owner = nil
    try? FileManager.default.removeItem(at: server)
  }

  private func store(_ data: Data, as name: String, in folder: URL) {
    try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    try? data.write(to: file(name, in: folder), options: [.atomic, .completeFileProtection])

    if !trimmed {
      trimmed = true
      trim(folder)
    }
  }

  private func file(_ name: String, in folder: URL) -> URL {
    folder.appending(path: name + ".json", directoryHint: .notDirectory)
  }

  private func trim(_ folder: URL) {
    let keys: [URLResourceKey] = [.fileSizeKey, .contentModificationDateKey]
    let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: keys)) ?? []
    let sized = files.compactMap { file -> (URL, Int, Date)? in
      guard let values = try? file.resourceValues(forKeys: Set(keys)) else { return nil }

      return (file, values.fileSize ?? 0, values.contentModificationDate ?? .distantPast)
    }
    var total = sized.reduce(0) { $0 + $1.1 }

    guard total > Self.limit else { return }

    for (file, size, _) in sized.sorted(by: { $0.2 < $1.2 }) where total > Self.room {
      try? FileManager.default.removeItem(at: file)
      total -= size
    }
  }
}
