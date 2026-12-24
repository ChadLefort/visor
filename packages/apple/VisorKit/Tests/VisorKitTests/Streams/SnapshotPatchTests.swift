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

func applyPatch(_ base: [String: JSONValue], _ patch: SnapshotPatch<JSONValue>, split: String) -> [String: JSONValue]? {
  guard
    case .array(let list) = base[split], let list = patch.list(list), var value = patch.fields(base, split: split)
  else { return nil }

  if !patch.unset.contains(split) { value[split] = .array(list) }

  return value
}

@Test(arguments: [
  "packages/shared/src/streams/snapshot-patch.fixtures.json",
  "packages/shared/src/streams/snapshot-patch-grow.fixtures.json",
])
func appliesPatchesLikeTypeScript(fixture: String) throws {
  let cases = try sharedFixture(fixture, as: [PatchCase].self)

  try #require(!cases.isEmpty)

  for item in cases {
    #expect(applyPatch(item.base, item.patch, split: item.split) == item.expected, "\(item.name)")
  }
}
