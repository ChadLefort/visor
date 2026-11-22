import ActivityKit
import Foundation
import VisorKit

/// Keeps what Visor shows outside the app in step with the dashboard: the widgets and the running
/// item's Live Activity.
enum Surfaces {
  static func update(needs: Needs, dashboard: Dashboard?, client: VisorClient?) {
    AppGroup.save(snapshot(needs, dashboard))

    if let dashboard { Task { await LiveActivities.sync(dashboard, client: client) } }
  }

  static func snapshot(_ needs: Needs, _ dashboard: Dashboard?) -> WidgetSnapshot {
    WidgetSnapshot(
      needs: needs.rows.prefix(WidgetSnapshot.maxNeeds).map {
        WidgetSnapshot.Item(
          key: $0.conversation ?? "", title: $0.title, detail: $0.subtitle,
          state: ActivityStatus(rawValue: $0.kind) ?? ActivityStatus(unknown: $0.kind))
      },
      needCount: needs.rows.count,
      running: (dashboard?.running ?? []).prefix(WidgetSnapshot.maxRunning).map(item)
    )
  }

  static func item(_ ticket: Ticket) -> WidgetSnapshot.Item {
    WidgetSnapshot.Item(
      key: ticket.key,
      title: ticket.summary,
      detail: [ticket.shownKey, ticket.question ?? ticket.statusLine].compactMap { $0 }.joined(separator: " · "),
      state: ActivityStatus(ticket)
    )
  }
}

/// The phone's one Live Activity for every run: started when a ticket or a chat's turn runs, updated as runs move and
/// wait on the owner, and ended with what each run came to once nothing runs or waits. Pushes from
/// the server take over once APNs is set up; until then the app keeps it current while it's open,
/// with the content the server would push.
enum LiveActivities {
  static func sync(_ dashboard: Dashboard, client: VisorClient?) async {
    guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }

    #if DEBUG
      // A tour's stand-in runs, which the demo's own dashboard mustn't replace.
      if DemoMode.activity != nil { return }
    #endif

    let conversations = dashboard.conversations
    // An ended activity stays listed until it's dismissed, and a chat's next turn needs a new one.
    var activities: [Activity<VisorActivityAttributes>] = []

    for activity in Activity<VisorActivityAttributes>.activities
    where activity.activityState != .ended && activity.activityState != .dismissed {
      activities.append(activity)
    }

    // The app's own start and the server's push-to-start can race; one is enough. The server keeps
    // the token a phone sent last, which may have been the one that ends, so the one that stays
    // says its own again.
    let extras = activities.dropFirst()

    for extra in extras { await extra.end(nil, dismissalPolicy: .immediate) }

    if !extras.isEmpty, let token = activities.first?.pushToken { await Notifications.tellActivity(token, on: client) }

    guard let activity = activities.first else {
      if let content = content(conversations, previous: nil) { start(content) }

      return
    }

    let previous = activity.content.state

    if let next = content(conversations, previous: previous) {
      if next != previous { await activity.update(.init(state: next, staleDate: nil)) }
    } else {
      let ended = RunsActivity.ended(previous, conversations)

      // One with nothing left to show, like only chats whose replies were read, goes at once.
      await activity.end(
        .init(state: ended, staleDate: nil),
        dismissalPolicy: ended.runs.isEmpty ? .immediate : .after(.now.addingTimeInterval(RunsActivity.dismissAfter)))
    }
  }

  // A run it doesn't show yet began about now, as far as the app can tell; the server's pushes say
  // when it really began.
  private static func content(_ conversations: [Ticket], previous: RunsActivity?) -> RunsActivity? {
    RunsActivity.of(conversations, previous: previous, now: .now) { _ in Date.now.timeIntervalSince1970 }
  }

  static func start(_ content: RunsActivity) {
    _ = try? Activity.request(
      attributes: VisorActivityAttributes(), content: .init(state: content, staleDate: nil), pushType: .token)
  }
}
