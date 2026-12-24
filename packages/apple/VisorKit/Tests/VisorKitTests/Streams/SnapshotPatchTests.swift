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

@Test(arguments: ["snapshot-patch", "snapshot-patch-grow"]) func appliesPatchesLikeTypeScript(file: String) throws {
  let cases = try sharedFixture("packages/shared/src/streams/\(file).fixtures.json", as: [PatchCase].self)

  try #require(!cases.isEmpty)

  for item in cases {
    #expect(applyPatch(item.base, item.patch, split: item.split) == item.expected, "\(item.name)")
  }
}
