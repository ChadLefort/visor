import Testing

@testable import VisorKit

@Test func theBundledContractLoads() {
  #expect(!Contract.shared.tools.isEmpty)
  #expect(!Contract.shared.themes.isEmpty)
  #expect(Contract.shared.media["video"]?.contains("mp4") == true)
}

@Test func everyStreamEventTheAppReadsIsOneTheServerSends() {
  #expect(Set(StreamEvent.allCases.map(\.rawValue)).isSubset(of: Contract.shared.events))
}

@Test func theNeedKindsAreTheServers() {
  #expect(NeedKind.allCases.map(\.rawValue) == Contract.shared.needKinds)
}

@Test func readsJiraKeysAsTheServerDoes() {
  #expect(JiraKey.matches("TEST-428"))
  #expect(JiraKey.matches("A-1"))
  #expect(!JiraKey.matches("test-428"))
  #expect(!JiraKey.matches("TEST-428 and more"))
}

// The web's instanceColor gives these for the same names.
@Test func picksAnInstanceColourAsTheWebDoes() {
  #expect(InstanceColors.color(for: "GLaDOS") == "#dcdcaa")
  #expect(InstanceColors.color(for: "visor") == "#ce9178")
}

@Test func readsALinkTheWayTheServerTakesIt() {
  #expect(ItemLinks("A-1")?.label == "A-1")
  #expect(ItemLinks(" https://github.com/aperture/test-chambers/pull/12 ")?.label == "PR #12")
  #expect(ItemLinks("not a link") == nil)
}

@Test func theRexActionsAreTheServers() {
  #expect(Set(RexAction.Name.allCases.map(\.rawValue)) == Set(Contract.shared.terminal.rexActions))
}
