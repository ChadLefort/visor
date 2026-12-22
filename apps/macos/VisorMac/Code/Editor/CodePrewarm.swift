import CoreFoundation
import Foundation
import SwiftUI
import Synchronization
import VisorKit

extension View {
  func prewarmsCode() -> some View { modifier(CodePrewarm()) }
}

private struct CodePrewarm: ViewModifier {
  @Environment(AppModel.self) private var app

  func body(content: Content) -> some View {
    content.task(id: app.dashboard == nil ? nil : app.client?.server.origin) {
      guard app.dashboard != nil, let client = app.client else { return }

      await MainThreadQuiet.wait()

      guard !Task.isCancelled else { return }

      StartupTimeline.mark("codePrewarm")
      CodeSession.prewarm(client)
    }
  }
}

// oxlint-disable-next-line visor/comments -- the main run loop's afterWaiting activity marks each time it wakes for work
/// Waits until the main run loop has slept through a whole quiet stretch, watched from another thread so the watching
/// never wakes it, or until the limit passes.
nonisolated private enum MainThreadQuiet {
  private static let quiet: Duration = .milliseconds(400)
  private static let poll: Duration = .milliseconds(100)
  private static let limit: Duration = .seconds(15)

  static func wait() async {
    let woke = Mutex(ContinuousClock.now)
    let observer = CFRunLoopObserverCreateWithHandler(nil, CFRunLoopActivity.afterWaiting.rawValue, true, 0) { _, _ in
      woke.withLock { $0 = .now }
    }

    CFRunLoopAddObserver(CFRunLoopGetMain(), observer, .commonModes)

    defer { CFRunLoopObserverInvalidate(observer) }

    await Task.detached(priority: .utility) {
      let start = ContinuousClock.now

      while start.duration(to: .now) < limit, !Task.isCancelled {
        if woke.withLock({ $0.duration(to: .now) }) >= quiet { return }

        try? await Task.sleep(for: poll)
      }
    }.value
  }
}
