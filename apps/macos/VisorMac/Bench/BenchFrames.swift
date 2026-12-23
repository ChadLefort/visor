#if DEBUG
  import AppKit

  // oxlint-disable-next-line visor/comments -- CVDisplayLink/NSView display link timing semantics
  /// The main window's display link, which calls once for each refresh the main thread is free to take. The time
  /// between two calls is a frame's duration: one refresh while the app keeps up, and a whole number more when the
  /// main thread was busy past one. So it counts layout and drawing on the main thread, which is where the app's own
  /// work runs, and not a frame the render server or the GPU presented late.
  final class BenchFrames: NSObject {
    private(set) var refresh: Double = 0
    private var link: CADisplayLink?
    private var each: ((CFTimeInterval) -> Void)?

    init(window: NSWindow) throws {
      super.init()

      guard let view = window.contentView else { throw BenchFailure("The window has no content to time.") }

      let link = view.displayLink(target: self, selector: #selector(tick))

      // oxlint-disable-next-line visor/comments -- a running display link wakes the CPU each refresh
      // Paused whenever nothing waits on it, so the link's own wakeups stay out of the idle readings.
      link.isPaused = true
      link.add(to: .main, forMode: .common)
      self.link = link
    }

    @objc private func tick(_ link: CADisplayLink) {
      refresh = link.targetTimestamp - link.timestamp
      each?(link.timestamp)
    }

    @discardableResult
    func record(act: @escaping () -> Void = {}, while running: @escaping (Double) -> Bool) async -> [Double] {
      var durations: [Double] = []
      var first: CFTimeInterval?
      var last: CFTimeInterval?

      await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
        each = { [weak self] now in
          if first == nil { act() }

          let start = first ?? now

          if let last { durations.append((now - last) * 1000) }

          first = start
          last = now

          guard !running(now - start) else { return }

          self?.each = nil
          self?.link?.isPaused = true
          done.resume()
        }
        link?.isPaused = false
      }

      return durations
    }

    func next() async {
      await record { _ in false }
    }

    func until(_ what: String, within seconds: Double = 30, _ met: @escaping () -> Bool) async throws {
      var reached = false

      await record { elapsed in
        reached = met()

        return !reached && elapsed < seconds
      }

      if !reached { throw BenchFailure(what) }
    }
  }

  struct BenchFailure: LocalizedError {
    let errorDescription: String?

    init(_ what: String) { errorDescription = what }
  }
#endif
