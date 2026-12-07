import SwiftUI
import Testing
import VisorKit

@testable import Visor

extension Snapshots {
  @Test func greetingAndCards() async throws {
    let app = try await FixtureVisor.app()
    let morning = try #require(Calendar.current.date(bySettingHour: 10, minute: 0, second: 0, of: .now))

    await app.homeSources.load(for: app.homeCards, dashboard: app.dashboard)

    try assertLook(
      NavigationStack { HomeView() }.environment(app).environment(\.greetingDate, morning), named: "home")
  }

  @Test(arguments: NeedKind.allCases.filter { $0 != .completed })
  func needsYouRow(kind: NeedKind) async throws {
    let app = try await FixtureVisor.app()
    let row = try #require(app.live.needs.rows.first { $0.need == kind }, "The fixture has no \(kind) row.")

    // oxlint-disable-next-line visor/comments
    // sizeThatFits offers a zero height, which squeezes the row to one line and its 52 pt minimum. Lists give rows
    // their full height.
    try assertLook(
      NeedRowView(row: row).fixedSize(horizontal: false, vertical: true).padding(16).environment(app),
      named: kind.rawValue, screen: false)
  }
}
