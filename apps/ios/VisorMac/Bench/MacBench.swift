#if DEBUG
  import AppKit
  import VisorKit

  // oxlint-disable-next-line visor/comments -- the bench's launch arguments
  /// What `bun run bench --only mac` has the app do (`tooling/ios/mac-bench.ts`). Launched with `-VisorBench launch`,
  /// `idle`, `browse` or `frames` against the demo `-VisorServer` names, it sizes its window to `-captureFrame`, runs
  /// that script with no input from outside, writes what it measured as JSON to the file `-VisorBenchOut` names, and
  /// quits. `-VisorBenchChat` and `-VisorBenchHeavyChat` are the titles of the demo's long and heavy chats.
  enum MacBench {
    private static let defaults = UserDefaults.standard
    private static let iterations = 5

    static func start() {
      guard let scenario = defaults.string(forKey: "VisorBench"), let out = defaults.string(forKey: "VisorBenchOut")
      else { return }

      Task {
        var report: [String: Any]

        do {
          report = try await run(scenario)

          if let failure = AppModel.shared.failure { report["failure"] = "The app showed: \(failure)" }
        } catch {
          report = ["failure": error.localizedDescription]
        }

        try? JSONSerialization.data(withJSONObject: report).write(to: URL(filePath: out))
        AppGroup.session?.clear()
        NSApp.terminate(nil)
      }
    }

    private static func run(_ scenario: String) async throws -> [String: Any] {
      let app = AppModel.shared
      let window = try await BenchWindow.main()
      let openedAtSize = try BenchWindow.size(window)
      let frames = try BenchFrames(window: window)

      await frames.next()

      let firstFrame = BenchUsage.sinceLaunch

      try await frames.until("Home showed no demo row.") {
        !app.connecting && app.dashboard != nil && !app.live.needs.rows.isEmpty
      }
      await frames.next()

      let content = BenchUsage.sinceLaunch

      try await BenchWindow.bringToFront(window)

      let script = BenchScript(window: window, frames: frames)

      var report: [String: Any] = [
        "launch": ["firstFrameMs": firstFrame, "contentMs": content, "openedAtSize": openedAtSize]
      ]

      switch scenario {
      case "launch": break
      case "idle": report["idle"] = try await idle(window, script)
      case "browse": report["browse"] = try await browse(script)
      case "frames": report["frames"] = try await measureFrames(script)
      default: throw BenchFailure("-VisorBench \(scenario) isn't a scenario.")
      }

      report["display"] = [
        "nominalHz": window.screen?.maximumFramesPerSecond ?? 0, "refreshMs": frames.refresh * 1000,
        "width": window.frame.width, "height": window.frame.height,
      ]

      return report
    }

    private static func chat(_ argument: String) throws -> String {
      guard let title = defaults.string(forKey: argument) else { throw BenchFailure("-\(argument) names no chat.") }

      return title
    }

    private static func idle(_ window: NSWindow, _ script: BenchScript) async throws -> [String: Any] {
      func windows() async throws -> [[String: Double]] {
        try await script.rest(3)

        var readings: [[String: Double]] = []

        for _ in 0..<iterations {
          let (cpu, wakeups) = (BenchUsage.cpu, BenchUsage.wakeups)

          try await script.rest(10)
          readings.append(["cpuMs": BenchUsage.cpu - cpu, "wakeups": BenchUsage.wakeups - wakeups])
        }

        return readings
      }

      let visible = try await windows()
      let cover = try await BenchWindow.cover(window)
      let occluded = try await windows()

      cover.close()

      return ["visible": visible, "occluded": occluded]
    }

    private static func browse(_ script: BenchScript) async throws -> [String: Any] {
      try await script.show([.work])
      try await script.rest(1.5)

      for argument in ["VisorBenchChat", "VisorBenchHeavyChat"] {
        try await script.open(try chat(argument))
        try await script.scroll(for: 2, back: false)
      }

      try await script.show([])
      try await script.rest(2)

      return ["footprint": BenchUsage.footprint, "peak": BenchUsage.peakFootprint]
    }

    private static func measureFrames(_ script: BenchScript) async throws -> [String: Any] {
      var measured: [String: [[Double]]] = [:]

      for (name, argument) in [("scroll long chat", "VisorBenchChat"), ("scroll heavy chat", "VisorBenchHeavyChat")] {
        for _ in 0..<iterations {
          try await script.open(try chat(argument))
          measured[name, default: []].append(try await script.scroll(for: 3, back: true))
        }
      }

      let long = try await script.open(try chat("VisorBenchChat"))

      for _ in 0..<iterations {
        measured["drawer drag", default: []].append(try await script.dragDrawer())
        try await script.rest(0.5)
      }

      for _ in 0..<iterations {
        measured["streaming", default: []].append(try await script.stream(into: long))
        try await script.rest(1)
      }

      for _ in 0..<iterations {
        measured["typing", default: []].append(try await script.type(into: long))
        try await script.rest(0.5)
      }

      return measured
    }
  }
#endif
