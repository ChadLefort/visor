import Foundation
import Testing

/// A fixture file the TypeScript tests read too, by its path from the repository's root, so the
/// app's copies of TypeScript rules fail here when they drift.
func sharedFixture<T: Decodable>(_ path: String, as type: T.Type = T.self) throws -> T {
  let url = URL(fileURLWithPath: #filePath)
    .deletingLastPathComponent()
    .appending(path: "../../../../../\(path)")
    .standardized

  return try JSONDecoder().decode(type, from: Data(contentsOf: url))
}

/// A response captured from `bun run dev:demo`, so the models keep reading what the server sends.
func fixture(_ name: String) throws -> Data {
  try Data(contentsOf: try #require(Bundle.module.url(forResource: "Fixtures/\(name)", withExtension: nil)))
}

func fixture<T: Decodable>(_ name: String, as type: T.Type = T.self) throws -> T {
  try JSONDecoder().decode(type, from: fixture(name))
}
