import Foundation
import Testing

@testable import VisorKit

/// The cases `packages/shared/src/snapshot-patch.test.ts` runs too.
private struct PatchCase: Decodable, Sendable, CustomTestStringConvertible {
  let name: String
  let split: String
  let base: [String: JSONValue]
  let patch: SnapshotPatch
  let expected: [String: JSONValue]?

  var testDescription: String { name }
}

private let cases: [PatchCase] = {
  let url = URL(fileURLWithPath: #filePath)
    .deletingLastPathComponent()
    .appending(path: "../../../../../packages/shared/src/snapshot-patch.fixtures.json")
    .standardized

  return (try? JSONDecoder().decode([PatchCase].self, from: Data(contentsOf: url))) ?? []
}()

@Test func fixturesLoad() {
  #expect(cases.count >= 10)
}

@Test(arguments: cases)
private func appliesLikeTypeScript(_ item: PatchCase) {
  #expect(applyPatch(item.base, item.patch, split: item.split) == item.expected)
}
