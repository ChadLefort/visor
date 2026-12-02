import BackgroundTasks
import Foundation
import UIKit
import VisorKit

enum RelayRenewal {
  private static var identifier: String { "\(Bundle.main.bundleIdentifier ?? "").relay-renewal" }

  static func register() {
    BGTaskScheduler.shared.register(forTaskWithIdentifier: identifier, using: .main) { task in
      nonisolated(unsafe) let task = task

      MainActor.assumeIsolated {
        let renewal = Task {
          let result = await Notifications.renew(on: AppModel.shared.homeClient)

          task.setTaskCompleted(success: result != .failed)
        }

        task.expirationHandler = { renewal.cancel() }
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
