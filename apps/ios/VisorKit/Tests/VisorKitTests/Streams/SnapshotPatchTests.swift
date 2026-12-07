import Foundation
import Testing

@testable import VisorKit

private struct PatchCase: Decodable {
  let name: String
  let split: String
  let base: [String: JSONValue]
  let patch: SnapshotPatch<JSONValue>
  let expected: [String: JSONValue]?
}

@Test func appliesPatchesLikeTypeScript() throws {
  let cases = try sharedFixture("packages/shared/src/streams/snapshot-patch.fixtures.json", as: [PatchCase].self)

  try #require(!cases.isEmpty)

  for item in cases {
    #expect(applyPatch(item.base, item.patch, split: item.split) == item.expected, "\(item.name)")
  }
}
