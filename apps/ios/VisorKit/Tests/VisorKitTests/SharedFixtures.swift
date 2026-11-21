import Foundation

/// A fixture file the TypeScript tests read too, by its path from the repository's root, so the
/// app's copies of TypeScript rules fail here when they drift.
func sharedFixture<T: Decodable>(_ path: String, as type: T.Type = T.self) throws -> T {
  let url = URL(fileURLWithPath: #filePath)
    .deletingLastPathComponent()
    .appending(path: "../../../../../\(path)")
    .standardized

  return try JSONDecoder().decode(type, from: Data(contentsOf: url))
}
