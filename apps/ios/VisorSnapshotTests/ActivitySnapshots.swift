import SwiftUI
import Testing
import VisorKit

@testable import Visor

// The runs' Live Activity, on the Lock Screen in the theme and in the expanded and compact island on
// black, for one run working, several, and one waiting on the owner.
extension Snapshots {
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
