import Foundation
import Testing

@testable import VisorKit

@Test func aRunTargetReadsTheServersVerdictAndCantTellBeforeAnAnswer() throws {
  let member = LinkMember(url: "https://studio.local", name: "Studio")
  let answer = try JSONDecoder().decode(
    RunInstances.Instance.self,
    from: Data(
      #"{"url":"u","run":{"status":"Will clone it","pickable":true},"todo":{"status":"No","pickable":false}}"#.utf8))
  let unasked = RunTarget(member, answer: nil)

  #expect(RunTarget(member, answer: answer).status == "Will clone it")
  #expect(unasked.pickable && unasked.status == "Can't tell")
}

@Test func addingARunPrefixesTheDraftOnce() {
  let once = Split.addingRun(to: "docs")

  #expect(Split.addingRun(to: once) == once)
  #expect(once.hasSuffix("docs"))
}
