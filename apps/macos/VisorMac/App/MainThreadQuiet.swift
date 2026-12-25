import CoreFoundation
import Foundation

// oxlint-disable-next-line visor/comments -- the main run loop sleeps between beforeWaiting and afterWaiting
/// Waits until the main run loop has slept through a whole quiet stretch: nothing left to draw and nobody typing,
/// scrolling or moving the pointer over the window. A busy main thread never sleeps, so it's never quiet.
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
