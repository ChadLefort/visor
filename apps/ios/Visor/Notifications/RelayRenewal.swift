import BackgroundTasks
import Foundation
import UIKit
import VisorKit

enum RelayRenewal {
  private static var identifier: String { "\(Bundle.main.bundleIdentifier ?? "").relay-renewal" }

  static func register() {
    BGTaskScheduler.shared.register(forTaskWithIdentifier: identifier, using: nil) { @Sendable task in
      let completion = Completion(task)
      let renewal = Task { @MainActor in
        completion.finish(await Notifications.renew(on: AppModel.shared.homeClient) != .failed)
      }

      task.expirationHandler = { @Sendable in
        renewal.cancel()
        completion.finish(false)
      }
    }
  }

  static func schedule() async {
    guard let issuedAt = RelayAttest.issuedAt else { return }

    let request = BGAppRefreshTaskRequest(identifier: identifier)

    request.earliestBeginDate = PushRelay.renewal(after: issuedAt)
    try? await BGTaskScheduler.shared.submitTaskRequest(request)
  }
}

// oxlint-disable-next-line visor/comments -- BackgroundTasks and App Attest can each finish first
// BackgroundTasks calls the expiration handler on its own queue, and App Attest may not stop when
// cancelled, so either may end the task first.
private nonisolated final class Completion: @unchecked Sendable {
  private let task: BGTask
  private let lock = NSLock()
  private var finished = false

  init(_ task: BGTask) { self.task = task }

  func finish(_ success: Bool) {
    let first = lock.withLock {
      defer { finished = true }

      return !finished
    }

    if first { task.setTaskCompleted(success: success) }
  }
}
