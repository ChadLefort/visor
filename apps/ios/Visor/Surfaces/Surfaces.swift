import ActivityKit
import AppIntents
import Foundation
import UIKit
import UserNotifications
import VisorKit

enum Surfaces: AppSurfaces {
  static func update(needs: Needs, dashboard: Dashboard?, client: VisorClient?) {
    let previous = AppGroup.snapshot
    let next = WidgetSnapshot.from(needs: needs, dashboard: dashboard, previous: previous)

    if next != previous { AppGroup.save(next) }

    if let dashboard { Task { await LiveActivities.sync(dashboard, client: client) } }
  }

  static func arrived(_ needs: Needs) {
    if !needs.loading { Task { await badge(count: needs.rows.count) } }
  }

  static func badge(count: Int) async {
    try? await UNUserNotificationCenter.current().setBadgeCount(count)
  }

  static func index(_ dashboard: Dashboard) { SpotlightIndex.shared.update(dashboard) }

  static func approved() { NeedsSnippetIntent.reload() }

  static func wear(_ theme: VisorTheme?) {
    let icon = VisorTheme.builtIn.first { $0.id == theme?.id }.map { "AppIcon-\($0.id)" }

    guard UIApplication.shared.alternateIconName != icon else { return }

    UIApplication.shared.setAlternateIconName(icon)
  }

  static func leave() {
    AppGroup.pushKey?.clear()
    AppGroup.save(.empty)
    SpotlightIndex.shared.clear()
    Task { await badge(count: 0) }
  }

  static func unregister(from client: VisorClient?) async { await Notifications.unregister(from: client) }

  static func signedOut() { Notifications.forget() }

  #if DEBUG
    static func showDemo() {
      if DemoMode.quickAsk { DemoMode.walkQuickAsk() }
      if let activity = DemoMode.activity { DemoMode.showRuns(activity) }
    }
  #endif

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

    guard let (linked, agents) = await ActivitySources.read(on: client) else { return }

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

    let key = AppGroup.pushKey?.load() ?? AppGroup.runKey?.loadOrMake()

    guard let activity = activities.first else {
      if case .show(let content) = RunsActivity.next(
        conversations, linked: linked, agents: agents, previous: nil, now: .now, signingWith: key)
      {
        start(content)
      }

      return
    }

    let previous = activity.content.state

    switch RunsActivity.next(
      conversations, linked: linked, agents: agents, previous: previous, now: .now, signingWith: key)
    {
    case .show(let next):
      if next != previous { await activity.update(.init(state: next, staleDate: nil)) }
    case .end(let ended):
      await activity.end(
        .init(state: ended, staleDate: nil),
        dismissalPolicy: ended.runs.isEmpty ? .immediate : .after(.now.addingTimeInterval(RunsActivity.dismissAfter)))
    }
  }

  static func start(_ content: RunsActivity) {
    _ = try? Activity.request(
      attributes: VisorActivityAttributes(), content: .init(state: content, staleDate: nil), pushType: .token)
  }
}

@MainActor
private enum ActivitySources {
  private static let fresh: TimeInterval = 10
  private static var heard: (origin: URL, at: Date, now: [LinkedNow])?
  private static var asked = 0

  static func read(on client: VisorClient?) async -> (linked: [LinkedNow], agents: [AgentPaneActivity])? {
    guard let client else { return nil }

    let origin = client.server.origin

    asked += 1

    let ask = asked

    guard let linked = await linked(on: client, from: origin),
      let agents = try? await RexConnection.agentActivity(client),
      ask == asked, linked.allSatisfy({ $0.error == nil })
    else { return nil }

    return (linked, agents)
  }

  private static func linked(on client: VisorClient, from origin: URL) async -> [LinkedNow]? {
    if let heard, heard.origin == origin, Date.now.timeIntervalSince(heard.at) < fresh { return heard.now }

    guard let now = try? await client.linkedNow() else { return nil }

    heard = (origin, .now, now)

    return now
  }
}
