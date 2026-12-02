import SwiftUI
import Testing
import VisorKit

@testable import Visor

extension Snapshots {
  @Test @MainActor
  func aForgedActivityRunActsOnNothing() async {
    let forged = RunClaim(
      key: "TEST-428", stageId: "implement", stage: "Implement", title: "Something harmless", instance: nil,
      mac: String(repeating: "A", count: 22))

    await #expect(throws: UnsignedRun.self) { try await IntentHandler().stop(forged) }
    await #expect(throws: UnsignedRun.self) { try await IntentHandler().approve(forged) }
  }

  @Test(arguments: ["working", "many", "needs"])
  func lockScreen(runs: String) throws {
    try assertLook(ActivityLockScreen(state: DemoMode.runs(runs)), named: runs, screen: false)
  }

  @Test(arguments: ["working", "many", "needs"])
  func island(runs: String) throws {
    let state = DemoMode.runs(runs)

    try assertLook(
      VStack(spacing: 16) {
        HStack(alignment: .top) {
          IslandMark(size: state.islandMarkSize)
          IslandHeadline(state: state)
          IslandTrailing(state: state)
        }
        IslandBody(state: state)
        HStack {
          Spacer()
          CompactTrailing(state: state)
        }
      }
      .padding(20)
      .background(.black, in: .rect(cornerRadius: 44))
      .padding(8),
      named: runs, screen: false)
  }
}
