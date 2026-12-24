import UserNotifications
import VisorKit

final class DeskAlerts {
  static let shared = DeskAlerts()

  private var client: VisorClient?
  private var stream: LiveStream?

  func follow(_ app: AppModel) async {
    #if DEBUG
      if DemoMode.server != nil { return }
    #endif

    let status = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
    let next = status == .authorized ? app.homeClient : nil

    guard next !== client else {
      stream?.reconnect()

      return
    }

    stream?.stop()
    client = next
    stream = next?.deskNotices()
    stream?.start { event in
      if let notice = DeskNotice(event), notice.missingFromNeeds { await Notifications.deliver(notice) }
    }
  }
}
