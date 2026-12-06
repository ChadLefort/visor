import Foundation
import Testing

@testable import VisorKit

private func host(_ id: String, key: String, machine: String?, name: String = "Atlas") throws -> RexHost {
  let rex = machine.map { #"{"available":true,"sessions":[],"keys":{},"popups":[],"hostId":"\#($0)"}"# } ?? "null"
  let json =
    ##"{"id":"\##(id)","name":"\##(name)","icon":"server","color":"#569cd6","key":"\##(key)","rex":\##(rex),"problem":null}"##

  return try JSONDecoder().decode(RexHost.self, from: Data(json.utf8))
}

@Test func aMachineInSeveralVisorsListsShowsOnceFromTheFirstThatReachesIt() throws {
  let shown = [
    try host("host:1", key: "atlas", machine: "atlas-id"), try host("host:2", key: "pbody", machine: "pbody-id"),
  ]
  let linked = [
    try host("host:9", key: "atlas-lan", machine: "atlas-id"), try host("host:8", key: "pbody", machine: nil),
    try host("host:7", key: "iron-horde", machine: nil, name: "The Iron Horde"),
  ]

  let merged = RexHost.merged([(via: "shown", hosts: shown), (via: "m1", hosts: linked)], besides: [])

  #expect(merged.map(\.host.id) == ["host:1", "host:2", "host:7"])
  #expect(merged.map(\.via) == ["shown", "shown", "m1"])
}

@Test func anUnreachableEntryGivesWayToOneThatReachesTheSameAddress() throws {
  let shown = [try host("host:1", key: "atlas", machine: nil)]
  let linked = [try host("host:9", key: "atlas", machine: "atlas-id")]

  let merged = RexHost.merged([(via: "shown", hosts: shown), (via: "m1", hosts: linked)], besides: [])

  #expect(merged.map(\.host.id) == ["host:9"])
  #expect(merged.map(\.via) == ["m1"])
}

@Test func aMachineRunningAVisorShowsAsThatVisorAndTwoEntriesInOneListStay() throws {
  let shown = [
    try host("host:1", key: "cake", machine: "cake-id", name: "Cake"),
    try host("host:2", key: "atlas", machine: "atlas-id"),
    try host("host:3", key: "atlas-lan", machine: "atlas-id"),
  ]

  let merged = RexHost.merged([(via: "shown", hosts: shown)], besides: ["cake-id"])

  #expect(merged.map(\.host.id) == ["host:2", "host:3"])
}

@Test func readsAHostListedByAVisor() throws {
  let json =
    ##"{"hosts":[{"id":"host:1","name":"The Iron Horde","icon":null,"color":"#4ec9b0","key":"abc","rex":null,"problem":"The Iron Horde didn't answer."}]}"##

  nonisolated struct Hosts: Decodable { let hosts: [RexHost] }

  let read = try JSONDecoder().decode(Hosts.self, from: Data(json.utf8)).hosts

  #expect(read.first?.problem == "The Iron Horde didn't answer.")
  #expect(read.first?.icon == nil)
  #expect(read.first?.rex == nil)
}
