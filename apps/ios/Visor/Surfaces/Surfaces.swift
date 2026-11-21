import ActivityKit
import Foundation
import VisorKit
import WidgetKit

/// Keeps what Visor shows outside the app in step with the dashboard: the widgets and the running
/// item's Live Activity.
enum Surfaces {
  static func update(needs: Needs, dashboard: Dashboard?) {
    if WidgetStore.write(snapshot(needs, dashboard)) { WidgetCenter.shared.reloadAllTimelines() }

    if let dashboard { Task { await LiveActivities.sync(dashboard) } }
  }

  static func snapshot(_ needs: Needs, _ dashboard: Dashboard?) -> WidgetSnapshot {
    WidgetSnapshot(
      needs: needs.rows.prefix(6).map {
        WidgetSnapshot.Item(
          key: $0.conversation ?? "", title: $0.title,
          detail: [$0.ref, $0.detail].compactMap { $0 }.joined(separator: " · "),
          kind: $0.kind)
      },
      needCount: needs.rows.count,
      running: (dashboard?.running ?? []).prefix(3).map(item),
      updated: .now
    )
  }

  static func item(_ ticket: Ticket) -> WidgetSnapshot.Item {
    WidgetSnapshot.Item(
      key: ticket.key,
      title: ticket.summary,
      detail: [ticket.shownKey, ticket.question ?? ticket.statusLine].compactMap { $0 }.joined(separator: " · "),
      kind: kind(ticket)
    )
  }

  static func kind(_ ticket: Ticket) -> String {
    switch ticket.status {
    case .approval: "approval"
    case .blocked: "blocked"
    case .running: "running"
    default: ticket.question != nil ? "question" : "finished"
    }
  }
}

/// The running item's Live Activity: started when work runs, updated as its stage moves, and ended
/// with an alert when it hands back or needs the owner. Pushes from the server take over once APNs
/// is set up; until then the app keeps it current while it's open.
enum LiveActivities {
  static func sync(_ dashboard: Dashboard) async {
    guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }

    let activities = Activity<VisorActivityAttributes>.activities

    for activity in activities {
      guard let ticket = dashboard.conversation(activity.attributes.key) else {
        await activity.end(nil, dismissalPolicy: .immediate)

        continue
      }

      let state = state(ticket, startedAt: activity.content.state.started)

      if ticket.status == .running {
        if state != activity.content.state { await activity.update(.init(state: state, staleDate: nil)) }
      } else {
        // It handed back or needs the owner: the end alerts, standing in for a notification.
        await activity.end(
          .init(state: state, staleDate: nil),
          dismissalPolicy: .after(.now.addingTimeInterval(15 * 60)))
      }
    }

    let shown = Set(activities.map(\.attributes.key))

    if let running = dashboard.running.first, !shown.contains(running.key), activities.isEmpty {
      start(running)
    }
  }

  static func start(_ ticket: Ticket) {
    let attributes = VisorActivityAttributes(key: ticket.key, title: ticket.summary, shownKey: ticket.shownKey)

    _ = try? Activity.request(
      attributes: attributes,
      content: .init(state: state(ticket, startedAt: .now), staleDate: nil),
      pushType: .token)
  }

  static func state(_ ticket: Ticket, startedAt: Date) -> VisorActivityAttributes.ContentState {
    let index = ticket.stages.firstIndex { $0.id == ticket.stage } ?? 0
    let status =
      switch ticket.status {
      case .running: "running"
      case .approval: "approval"
      case .blocked: "blocked"
      default: ticket.question != nil ? "question" : "done"
      }

    return .init(
      stage: ticket.isChat ? "Working" : ticket.stageName,
      stageIndex: index,
      stageCount: max(ticket.stages.count, 1),
      status: status,
      detail: ticket.blocker ?? ticket.question ?? ticket.statusLine,
      startedAt: startedAt.timeIntervalSince1970)
  }
}
