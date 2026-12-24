import AppKit
import UserNotifications
import VisorKit

enum Notifications {
  private static let approval = NotificationButtons.server.approvalCategory

  static let categories: Set<UNNotificationCategory> = [
    UNNotificationCategory(
      identifier: approval,
      actions: [UNNotificationAction(identifier: approve, title: "Approve", options: [.authenticationRequired])],
      intentIdentifiers: [])
  ]

  private static var told: [String: Bool]?

  static func requestPermission() async {
    _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
    await DeskAlerts.shared.follow(.shared)
  }

  static func deliver(_ needs: Needs) {
    let rows = Dictionary(needs.rows.map { (id($0), $0) }) { first, _ in first }
    let fresh = told.map { told in rows.filter { told[$0.key] == nil } } ?? [:]
    let kept = (told ?? [:]).filter { rows[$0.key] != nil || $0.value }

    told = (kept.count > 500 ? [:] : kept).merging(rows.mapValues { $0.conversation == nil && $0.linkedKey == nil }) {
      $1
    }

    Task {
      let center = UNUserNotificationCenter.current()
      let gone = await center.deliveredNotifications().map(\.request.identifier).filter {
        rows[$0] == nil && $0 != DeskNotice.linkRequest
      }

      center.removeDeliveredNotifications(withIdentifiers: gone)

      for (id, row) in fresh {
        try? await center.add(UNNotificationRequest(identifier: id, content: content(row), trigger: nil))
      }
    }
  }

  static func deliver(_ notice: DeskNotice) async {
    let content = UNMutableNotificationContent()

    content.title = notice.title
    content.body = notice.body
    content.sound = .default
    content.userInfo = ["link": (notice.link ?? .needs).url.absoluteString]

    try? await UNUserNotificationCenter.current().add(
      UNNotificationRequest(identifier: notice.tag, content: content, trigger: nil))
  }

  static func clear() {
    told = nil
    UNUserNotificationCenter.current().removeAllDeliveredNotifications()
  }

  static func presenting(_ notification: UNNotification, app: AppModel) -> UNNotificationPresentationOptions {
    guard NSApp.isActive, let shown = app.presence.shown, let link = link(notification.request.content.userInfo),
      shown == OnScreen(link, on: nil)
    else { return [.banner, .list, .sound] }

    return []
  }

  static func handle(_ response: UNNotificationResponse, app: AppModel) async {
    let info = response.notification.request.content.userInfo

    guard response.actionIdentifier != UNNotificationDismissActionIdentifier,
      !(await answer(response, key: info["key"] as? String, stage: info["stage"] as? String, app: app))
    else { return }

    app.openFound(link(info) ?? .needs)
  }

  private static func id(_ row: NeedRow) -> String {
    [row.id, row.kind, row.approval?.stage ?? ""].joined(separator: "|")
  }

  private static func link(_ info: [AnyHashable: Any]) -> DeepLink? {
    (info["link"] as? String).flatMap(URL.init(string:)).flatMap(DeepLink.init)
  }

  private static func content(_ row: NeedRow) -> UNNotificationContent {
    let content = UNMutableNotificationContent()

    content.title = row.instance.map { "\($0.name) · \(row.title)" } ?? row.title
    content.body = row.subtitle
    content.sound = .default
    content.threadIdentifier = row.conversation ?? row.id
    content.userInfo = ["link": (row.localLink ?? .needs).url.absoluteString]

    if row.instance == nil, let key = row.conversation, let stage = row.approval?.stage {
      content.categoryIdentifier = approval
      content.userInfo["key"] = key
      content.userInfo["stage"] = stage
    }

    return content
  }
}
