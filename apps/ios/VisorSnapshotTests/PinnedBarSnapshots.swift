import SwiftUI
import Testing
import VisorKit

@testable import Visor

extension Snapshots {
  @Test(arguments: [false, true])
  func pinnedBar(scrolled: Bool) throws {
    let app = try FixtureVisor.idleApp()

    try assertLook(
      NavigationStack { PinnedBarHost(position: ScrollPosition(edge: scrolled ? .bottom : .top)) }.environment(app),
      named: scrolled ? "scrolled" : "rest")
  }
}

private struct PinnedBarHost: View {
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State var position: ScrollPosition
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var tab = 0

  var body: some View {
    CardList {
      SwipeCard {
        ForEach(0..<40, id: \.self) { row in
          Text("Row \(row)").foregroundStyle(Palette.text).cardRowSurface()
        }
      }
    }
    .scrollPosition($position)
    .pageTitle("Work")
    .pinnedBar(.top) {
      Picker("Board", selection: $tab) {
        Text("Open").tag(0)
        Text("Done").tag(1)
      }
      .pickerStyle(.segmented)
    }
  }
}
