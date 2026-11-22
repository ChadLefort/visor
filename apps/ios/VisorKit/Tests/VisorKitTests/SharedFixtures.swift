import Foundation
import Testing

/// The fixtures the TypeScript tests read too, listed in `packages/shared/shared-fixtures.json` so a
/// change to one runs these tests.
private let sharedFixtureList = "packages/shared/shared-fixtures.json"

private enum SharedFixtureError: Error, CustomStringConvertible {
  case noRepository
  case unlisted(String)

  var description: String {
    switch self {
    case .noRepository: "No folder above this file holds \(sharedFixtureList)."
    case .unlisted(let path): "\(path) isn't in \(sharedFixtureList), so changing it wouldn't run these tests."
    }
  }
}

/// The repository's root: the nearest folder above this file that holds the shared fixture list.
private func repositoryRoot() throws -> URL {
  var folder = URL(fileURLWithPath: #filePath).deletingLastPathComponent()

  while folder.pathComponents.count > 1 {
    if FileManager.default.fileExists(atPath: folder.appending(path: sharedFixtureList).path) { return folder }

    folder = folder.deletingLastPathComponent()
  }

  throw SharedFixtureError.noRepository
}

/// A fixture the TypeScript tests read too, by its path from the repository's root, so the app's
/// copies of TypeScript rules fail here when they drift.
func sharedFixture<T: Decodable>(_ path: String, as type: T.Type = T.self) throws -> T {
  let root = try repositoryRoot()
  let listed = try JSONDecoder().decode([String].self, from: Data(contentsOf: root.appending(path: sharedFixtureList)))

  guard listed.contains(path) else { throw SharedFixtureError.unlisted(path) }

  return try JSONDecoder().decode(type, from: Data(contentsOf: root.appending(path: path)))
}

/// A response captured from `bun run dev:demo`, so the models keep reading what the server sends.
func fixture(_ name: String) throws -> Data {
  try Data(contentsOf: try #require(Bundle.module.url(forResource: "Fixtures/\(name)", withExtension: nil)))
}

func fixture<T: Decodable>(_ name: String, as type: T.Type = T.self) throws -> T {
  try JSONDecoder().decode(type, from: fixture(name))
}
