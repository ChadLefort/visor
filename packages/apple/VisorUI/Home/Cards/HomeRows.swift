import SwiftUI
import VisorKit

extension Dashboard {
  var nextCrons: [Cron] {
    (crons ?? []).filter { $0.isEnabled && ($0.nextRun ?? .distantPast) > .now }
      .sorted { ($0.nextRunAt ?? "") < ($1.nextRunAt ?? "") }
  }
}

extension Cron {
  var nextRunLabel: String {
    nextRun.map { DayTime.text($0, otherwise: .dateTime.weekday(.abbreviated).hour()) } ?? ""
  }
}

extension View {
  func followsHomeSources() -> some View { modifier(FollowsHomeSources()) }
}

private struct FollowsHomeSources: ViewModifier {
  @Environment(AppModel.self) private var app
  @Environment(\.windowVisibility) private var window

  func body(content: Content) -> some View {
    content.task(id: app.homeSources.origin(of: app.homeCards, dashboard: app.dashboard)) {
      while !Task.isCancelled {
        await app.homeSources.load(for: app.homeCards, dashboard: app.dashboard)
        try? await Task.sleep(for: .seconds(60))
        await window.seen()
      }
    }
  }
}
