import Foundation

enum OpenDirectories {
  private struct Kept: Codable {
    let folder: String
    let open: [String]
  }

  private static let limit = 30
  private static let keptKey = AccountDefaults.key("codeOpenFolders")

  private static var kept: [Kept] {
    UserDefaults.standard.data(forKey: Self.keptKey)
      .flatMap { try? JSONDecoder().decode([Kept].self, from: $0) } ?? []
  }

  static func read(_ directory: String) -> Set<String> {
    Set(kept.first { $0.folder == directory }?.open ?? [])
  }

  static func keep(_ open: Set<String>, for directory: String) {
    let others = kept.filter { $0.folder != directory }
    let next = (open.isEmpty ? others : [Kept(folder: directory, open: open.sorted())] + others).prefix(limit)

    if let data = try? JSONEncoder().encode(Array(next)) {
      UserDefaults.standard.set(data, forKey: Self.keptKey)
    }
  }
}
