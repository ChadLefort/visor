import Foundation
import Testing

@testable import VisorKit

private let sharedFixtureList = "packages/shared/shared-fixtures.json"

private enum SharedFixtureError: Error, CustomStringConvertible {
  case noRepository
  case unlisted(String)

  var description: String {
    switch self {
    case .noRepository: "No directory above this file holds \(sharedFixtureList)."
    case .unlisted(let path): "\(path) isn't in \(sharedFixtureList), so changing it wouldn't run these tests."
    }
  }
}

private func repositoryRoot() throws -> URL {
  var directory = URL(fileURLWithPath: #filePath).deletingLastPathComponent()

  while directory.pathComponents.count > 1 {
    if FileManager.default.fileExists(atPath: directory.appending(path: sharedFixtureList).path) { return directory }

    directory = directory.deletingLastPathComponent()
  }

  throw SharedFixtureError.noRepository
}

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

func decoded<T: Decodable>(_ json: String, as type: T.Type = T.self) throws -> T {
  try JSONDecoder().decode(type, from: Data(json.utf8))
}

func demoSnapshot() throws -> ServerSentEvent {
  let line = String(decoding: try fixture("conversation.sse"), as: UTF8.self)
    .components(separatedBy: "\n").first { $0.hasPrefix("data: ") }

  return ServerSentEvent(event: "snapshot", data: String(try #require(line).dropFirst(6)))
}
