import Foundation
import VisorKit

extension AppModel {
  func homeQuiet(_ kind: HomeCard.Kind) -> String? {
    switch kind {
    case .needs:
      live.needsLoaded && live.needsProblem == nil && live.needs.rows.isEmpty ? "All clear" : nil
    case .today:
      homeSources.today(dashboard, live: live) == .events([])
        && finishedCrons(in: dashboard, archived: dashboard?.archivedCronsToday() ?? []).isEmpty
        ? "Nothing left today" : nil
    case .todos:
      dashboard.map { TodoGroups($0.todos ?? []).open.isEmpty } == true ? "Nothing to do" : nil
    case .working:
      dashboard.map { $0.running.isEmpty && $0.nextCrons.isEmpty } == true ? "Nothing running" : nil
    case .weather, .clock, .server, .containers:
      nil
    }
  }

  func finishedCrons(in dashboard: Dashboard?, archived: [String], now: Date = .now) -> [FinishedCron] {
    let found = ChatsService.archived(keys: archived).flatMap { queries[$0].value ?? [] }

    return dashboard?.finishedCrons(archived: found, now: now) ?? []
  }
}
