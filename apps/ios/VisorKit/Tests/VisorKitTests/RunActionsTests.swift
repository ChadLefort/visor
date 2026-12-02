import Foundation
import Testing

@testable import VisorKit

private func run(
  _ key: String, project: String, state: String = "handed-back", branch: String? = "b", instance: Bool = false
)
  -> String
{
  let branch = branch.map { #","branch":"\#($0)""# } ?? ""
  let peer = instance ? #","instance":{"url":"https://studio.local","name":"Studio"}"# : ""

  return
    #"{"key":"\#(key)","title":"\#(key)","state":"\#(state)","project":"\#(project)","stopsAfter":"implement"\#(branch)\#(peer)}"#
}

private func split(_ runs: [String]) throws -> Split {
  try JSONDecoder().decode(Split.self, from: Data(#"{"mode":"chat","runs":[\#(runs.joined(separator: ","))]}"#.utf8))
}

@Test func combineStacksHandedBackBranchesOfTheFirstSharedProject() throws {
  let runs = try split([
    run("solo", project: "/web"),
    run("api-1", project: "/api"),
    run("working", project: "/api", state: "working"),
    run("no-branch", project: "/api", branch: nil),
    run("remote", project: "/api", instance: true),
    run("api-2", project: "/api"),
  ])

  #expect(runs.combinable.map(\.key) == ["api-1", "api-2"])
  #expect(try split([run("a", project: "/api"), run("b", project: "/web")]).combinable.isEmpty)
}

@Test func aRunMovesOnlyWhereItCouldWork() throws {
  let member = LinkMember(url: "https://studio.local", name: "Studio")
  let answer = { (json: String) in try JSONDecoder().decode(RunInstances.Instance.self, from: Data(json.utf8)) }

  #expect(RunTarget(member, answer: nil).pickable)
  #expect(
    try !RunTarget(member, answer: answer(#"{"url":"u","online":false,"repository":"has","canClone":true}"#)).pickable)
  #expect(
    try !RunTarget(member, answer: answer(#"{"url":"u","online":true,"repository":"missing","canClone":false}"#))
      .pickable)
  #expect(
    try RunTarget(member, answer: answer(#"{"url":"u","online":true,"repository":"missing","canClone":true}"#))
      .pickable)
}

@Test func removeOffersItsRunsTickedOnlyWhenNoneStillWork() throws {
  let removable = { (json: String) in try JSONDecoder().decode(RemovableRuns.self, from: Data(json.utf8)) }
  let idle = try removable(#"{"runs":[{"key":"a","title":"A","live":false},{"key":"b","title":"B","live":false}]}"#)
  let busy = try removable(#"{"runs":[{"key":"a","title":"A","live":true,"instance":"Studio"}]}"#)

  #expect(idle.choice.ticked)
  #expect(!busy.choice.ticked)
  #expect(busy.choice.description.contains("A (on Studio)"))
}

@Test func addingARunPrefixesTheDraftOnce() {
  let once = Split.addingRun(to: "docs")

  #expect(Split.addingRun(to: once) == once)
  #expect(once.hasSuffix("docs"))
}
