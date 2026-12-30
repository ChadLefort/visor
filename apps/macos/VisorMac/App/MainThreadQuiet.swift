import CoreFoundation
import Foundation

// oxlint-disable-next-line visor/comments -- a busy main thread never sleeps between beforeWaiting and afterWaiting, so a whole stretch asleep means nothing to draw and no input
nonisolated enum MainThreadQuiet {
  private static let quiet: DispatchTimeInterval = .milliseconds(400)

  static func wait() async {
    let (busy, ending) = AsyncStream.makeStream(of: Never.self)
    let rest = DispatchSource.makeTimerSource(queue: .global(qos: .utility))

    rest.setEventHandler { ending.finish() }
    rest.schedule(deadline: .distantFuture)
    rest.activate()

    let turns = CFRunLoopActivity.beforeWaiting.rawValue | CFRunLoopActivity.afterWaiting.rawValue
    let observer = CFRunLoopObserverCreateWithHandler(nil, turns, true, Int.max) { _, turn in
      rest.schedule(deadline: turn == .beforeWaiting ? .now() + quiet : .distantFuture)
    }

    CFRunLoopAddObserver(CFRunLoopGetMain(), observer, .commonModes)

    defer {
      CFRunLoopObserverInvalidate(observer)
      rest.cancel()
    }

    for await _ in busy {}
  }
}
