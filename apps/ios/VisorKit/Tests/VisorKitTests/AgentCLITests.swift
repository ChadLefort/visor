import Foundation
import Testing

@testable import VisorKit

@Test func namesAPlaceWithoutAPathUnlessItsAProject() throws {
  let encode = { (place: AgentPlace) in
    try JSONSerialization.jsonObject(with: JSONEncoder().encode(place)) as? [String: String]
  }

  #expect(try encode(.home) == ["kind": "home"])
  #expect(try encode(.here) == ["kind": "here"])
  #expect(try encode(.project("/work/visor")) == ["kind": "project", "path": "/work/visor"])
}
