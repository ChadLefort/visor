import Foundation
import Testing

@testable import VisorKit

@Suite("Viewed files")
struct ViewedFilesTests {
  private struct Fixtures: Decodable {
    struct TestCase: Decodable {
      let path: String
      let expected: Bool
    }

    struct FingerprintCase: Decodable {
      let name: String
      let prevObjectId: String?
      let newObjectId: String?
      let deletionLines: [String]
      let additionLines: [String]
      let expected: String
    }

    struct MarkCase: Decodable {
      let saved: [String]
      let fingerprint: String
      let viewed: Bool
      let expected: [String]
    }

    let testFiles: [TestCase]
    let fingerprints: [FingerprintCase]
    let marks: [MarkCase]
  }

  private func loadFixtures() throws -> Fixtures {
    let url = URL(fileURLWithPath: #filePath)
      .deletingLastPathComponent()
      .deletingLastPathComponent()
      .deletingLastPathComponent()
      .deletingLastPathComponent()
      .deletingLastPathComponent()
      .deletingLastPathComponent()
      .deletingLastPathComponent()
      .appendingPathComponent("packages/shared/src/git/viewed-files.fixtures.json")

    return try JSONDecoder().decode(Fixtures.self, from: Data(contentsOf: url))
  }

  @Test func matchesSharedTestFileFixtures() throws {
    let fixtures = try loadFixtures()

    for item in fixtures.testFiles {
      #expect(ViewedFiles.isTestFile(item.path) == item.expected, "path: \(item.path)")
    }
  }

  @Test func matchesSharedFingerprintFixtures() throws {
    let fixtures = try loadFixtures()

    for item in fixtures.fingerprints {
      let actual = ViewedFiles.fingerprint(
        name: item.name, prevObjectId: item.prevObjectId, newObjectId: item.newObjectId,
        deletionLines: item.deletionLines, additionLines: item.additionLines)

      #expect(actual == item.expected, "name: \(item.name)")
    }
  }

  @Test func aMarkKeepsWhatAnotherReviewSavedMeanwhile() throws {
    let suite = "viewed-\(UUID().uuidString)"
    let defaults = try #require(UserDefaults(suiteName: suite))
    defer { defaults.removePersistentDomain(forName: suite) }

    for item in try loadFixtures().marks {
      defaults.set(item.saved, forKey: ViewedFiles.storageKey)

      #expect(ViewedFiles.mark(item.fingerprint, viewed: item.viewed, in: defaults) == item.expected)
      #expect(ViewedFiles.read(from: defaults) == item.expected)
    }
  }
}
