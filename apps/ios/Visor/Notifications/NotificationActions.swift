import UserNotifications
import VisorKit

extension Notifications {
  static let approve = NotificationButtons.server.actions.approve
  static let reply = NotificationButtons.server.actions.reply
  static let stop = NotificationButtons.server.actions.stop
  static let rexAllow = NotificationButtons.server.actions.rexAllow
  static let rexDeny = NotificationButtons.server.actions.rexDeny
  static let rexOption1 = NotificationButtons.server.actions.rexOption1
  static let rexOption2 = NotificationButtons.server.actions.rexOption2
  static let rexOption3 = NotificationButtons.server.actions.rexOption3
  static let rexReply = NotificationButtons.server.actions.rexReply

  static func answer(
    _ response: UNNotificationResponse, key: String?, stage: String?, app: AppModel
  ) async -> Bool {
    switch response.actionIdentifier {
    case approve:
      if let key, let stage {
        await act("Couldn't approve", app) { try await app.approve(key, stage: stage, on: $0) }
      }
    case stop:
      if let key { await act("Couldn't stop", app) { try await $0.stop(key) } }
    case reply:
      if let key, let text = (response as? UNTextInputNotificationResponse)?.userText, !text.isEmpty {
        await act("Couldn't reply", app) { try await $0.sendMessage(text, to: key) }
      }
    default: return false
    }

    return true
  }

  private static func act(_ what: String, _ app: AppModel, _ action: (VisorClient) async throws -> Void) async {
    guard let client = app.homeClient else {
      app.failure = "\(what): \(NotSignedIn().localizedDescription)"

      return
    }

    await app.attempt(what, on: client, action)
  }

  static func tell(_ client: VisorClient?, _ report: @escaping (VisorClient) async throws -> Void) {
    guard let client else { return }

    Task { try? await report(client) }
  }
}
