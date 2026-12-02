import ActivityKit
import Foundation
import VisorKit

enum Surfaces {
  static func update(needs: Needs, dashboard: Dashboard?, client: VisorClient?) {
    AppGroup.save(WidgetSnapshot.from(needs: needs, dashboard: dashboard, previous: AppGroup.snapshot))

    if let dashboard { Task { await LiveActivities.sync(dashboard, client: client) } }
  }

  static func refresh(on client: VisorClient) async {
    let (updated, dashboard) = await WidgetSnapshot.fetch(using: client, previous: AppGroup.snapshot)

    if let updated { AppGroup.save(updated) }

    if let dashboard { await LiveActivities.sync(dashboard, client: client) }
  }
}

enum LiveActivities {
  static func sync(_ dashboard: Dashboard, client: VisorClient?) async {
    guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }

    #if DEBUG
      if DemoMode.activity != nil { return }
    #endif

    guard let linked = await LinkedRuns.read(on: client) else { return }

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
      if let content = content(conversations, linked: linked, previous: nil) { start(content) }

      return
    }

    let previous = activity.content.state

    if let next = content(conversations, linked: linked, previous: previous) {
      if next != previous { await activity.update(.init(state: next, staleDate: nil)) }
    } else {
      let ended = signed(RunsActivity.ended(previous, conversations, linked: linked))

      await activity.end(
        .init(state: ended, staleDate: nil),
        dismissalPolicy: ended.runs.isEmpty ? .immediate : .after(.now.addingTimeInterval(RunsActivity.dismissAfter)))
    }
  }

  // A run it doesn't show yet began about now, as far as the app can tell; the server's pushes say
  // when it really began.
  private static func content(
    _ conversations: [Ticket], linked: [LinkedNow], previous: RunsActivity?
  )
    -> RunsActivity?
  {
    RunsActivity.of(conversations, linked: linked, previous: previous, now: .now) { _ in
      Date.now.timeIntervalSince1970
    }
    .map(signed)
  }

  private static func signed(_ content: RunsActivity) -> RunsActivity {
    (AppGroup.pushKey?.load() ?? AppGroup.runKey?.loadOrMake()).map(content.signed(with:)) ?? content
  }

  static func start(_ content: RunsActivity) {
    _ = try? Activity.request(
      attributes: VisorActivityAttributes(), content: .init(state: content, staleDate: nil), pushType: .token)
  }
}

@MainActor
private enum LinkedRuns {
  private static let fresh: TimeInterval = 10
  private static var heard: (origin: URL, at: Date, now: [LinkedNow])?
  private static var asked = 0

  static func read(on client: VisorClient?) async -> [LinkedNow]? {
    guard let client else { return nil }

    let origin = client.server.origin

    asked += 1

    let ask = asked

    if let heard, heard.origin == origin, Date.now.timeIntervalSince(heard.at) < fresh { return whole(heard.now) }

    guard let now = try? await client.linkedNow() else { return nil }

    heard = (origin, .now, now)

    return ask == asked ? whole(now) : nil
  }

  private static func whole(_ now: [LinkedNow]) -> [LinkedNow]? { now.allSatisfy { $0.error == nil } ? now : nil }
}
