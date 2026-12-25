#if DEBUG
  import AppKit

  /// One iteration of a bench step: each frame's duration, each main-thread stretch past the stall limit, and for a
  /// step that opens, switches or types something, the time from acting to the frame that showed it. The view bodies
  /// `HitchMeter` counted and the stored defaults that changed say what the step made the app redo.
  struct BenchSample {
    var frames: [Double]
    var stalls: [Double]
    var mainMs = 0.0
    var walls: [Double] = []
    var phases: [String: [Double]] = [:]
    var readings: [String: Double] = [:]
    var bodies: [String: Int] = [:]
    var defaultsChanged: Set<String> = []

    var report: [String: Any] {
      ["frames": frames, "stalls": stalls, "walls": walls].merging(phases.isEmpty ? [:] : ["phases": phases]) { $1 }
        .merging(readings.isEmpty ? [:] : ["readings": readings]) { $1 }
    }

    static func + (one: BenchSample, other: BenchSample) -> BenchSample {
      BenchSample(
        frames: one.frames + other.frames, stalls: one.stalls + other.stalls, mainMs: one.mainMs + other.mainMs,
        walls: one.walls + other.walls,
        phases: one.phases.merging(other.phases, uniquingKeysWith: +),
        readings: one.readings.merging(other.readings) { $1 },
        bodies: one.bodies.merging(other.bodies, uniquingKeysWith: +),
        defaultsChanged: one.defaultsChanged.union(other.defaultsChanged))
    }
  }

  // oxlint-disable-next-line visor/comments -- a run loop's busy stretch runs from afterWaiting to beforeWaiting
  /// What the app does while a sample records: each stretch the main run loop spends awake, from waking to waiting
  /// again, longer than a 60 Hz frame (time input couldn't get through), the view bodies it evaluates and the stored
  /// defaults it writes.
  final class BenchMeter {
    private static let limit = 1000.0 / 60
    private static let working = 4.0
    private(set) var lastBusy: CFTimeInterval = 0
    private(set) var lastStretch = 0.0
    private var observer: CFRunLoopObserver?
    private var defaultsWatch: (any NSObjectProtocol)?
    private let defaultsBefore = BenchMeter.storedDefaults()
    private let mainBefore = BenchUsage.main
    private var stalls: [Double] = []

    init() {
      var awake = CACurrentMediaTime()
      let activities = CFRunLoopActivity.afterWaiting.rawValue | CFRunLoopActivity.beforeWaiting.rawValue

      let observer = CFRunLoopObserverCreateWithHandler(nil, activities, true, Int.max) { [weak self] _, activity in
        let now = CACurrentMediaTime()

        guard activity == .beforeWaiting else {
          awake = now

          return
        }

        let busy = (now - awake) * 1000

        guard busy > Self.working else { return }

        MainActor.assumeIsolated {
          self?.lastBusy = now
          self?.lastStretch = busy

          if busy > Self.limit { self?.stalls.append(busy) }
        }
      }

      CFRunLoopAddObserver(CFRunLoopGetMain(), observer, .commonModes)
      self.observer = observer
      HitchMeter.startCounting()
      defaultsWatch = NotificationCenter.default.addObserver(
        forName: UserDefaults.didChangeNotification, object: nil, queue: .main
      ) { _ in
        MainActor.assumeIsolated { HitchMeter.body("defaults written") }
      }
    }

    func stop(frames: [Double], walls: [Double] = []) -> BenchSample {
      if let observer { CFRunLoopObserverInvalidate(observer) }

      if let defaultsWatch { NotificationCenter.default.removeObserver(defaultsWatch) }

      observer = nil
      defaultsWatch = nil

      let after = Self.storedDefaults()

      return BenchSample(
        frames: frames, stalls: stalls, mainMs: BenchUsage.main - mainBefore, walls: walls,
        bodies: HitchMeter.stopCounting(),
        defaultsChanged: Set(after.keys.filter { after[$0] != defaultsBefore[$0] }))
    }

    private static func storedDefaults() -> [String: String] {
      UserDefaults.standard.persistentDomain(forName: Bundle.main.bundleIdentifier ?? "")?.mapValues { "\($0)" } ?? [:]
    }
  }

  private final class BenchFlag {
    var done = false
  }

  extension BenchFrames {
    func sample(
      act: @escaping () -> Void = {}, while running: @escaping (Double) -> Bool
    ) async -> BenchSample {
      let meter = BenchMeter()

      return meter.stop(frames: await record(act: act, while: running))
    }

    /// Acts, then records until `met` holds and for `settle` seconds more; the wall time runs to the first frame
    /// `met` held at.
    func timed(
      _ what: String, within seconds: Double = 15, settle: Double = 0.5, until met: @escaping () -> Bool = { true },
      act: @escaping () -> Void
    ) async throws -> BenchSample {
      let meter = BenchMeter()
      var started = CACurrentMediaTime()
      var shown: CFTimeInterval?

      let begin = {
        started = CACurrentMediaTime()
        act()
      }
      let frames = await record(act: begin) { elapsed in
        let now = CACurrentMediaTime()

        if shown == nil, elapsed > 0, met() { shown = now }

        guard let shown else { return now - started < seconds }

        return now - shown < settle
      }

      let sample = meter.stop(frames: frames, walls: shown.map { [($0 - started) * 1000] } ?? [])

      guard shown != nil else { throw BenchFailure(what) }

      return sample
    }

    func during(_ work: () async -> Void) async -> BenchSample {
      let meter = BenchMeter()
      let flag = BenchFlag()
      var recording: Task<[Double], Never>?

      await withCheckedContinuation { (begun: CheckedContinuation<Void, Never>) in
        recording = Task { await record(act: { begun.resume() }) { _ in !flag.done } }
      }
      await work()
      flag.done = true

      return meter.stop(frames: await recording?.value ?? [])
    }
  }
#endif
