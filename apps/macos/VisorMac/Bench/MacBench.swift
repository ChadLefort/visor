#if DEBUG
  import AppKit
  import VisorKit

  // oxlint-disable-next-line visor/comments -- the bench's launch arguments
  /// What `bun run bench --only mac` has the app do (`tooling/ios/mac-bench.ts`). Launched with `-VisorBench` and a
  /// script (`launch`, `navigation`, `busy-launch`, `busy-navigation`, `idle`, `browse`, `leave`, `relaunch`, `editor`, or a suite `BenchSuites` names) against the demo
  /// `-VisorServer` names, it sizes its window to `-captureFrame`, runs that script with no input from outside, writes
  /// what it measured as JSON to the file `-VisorBenchOut` names, and quits. `-VisorBenchChat` and `-VisorBenchHeavyChat` are the titles of the demo's long
  /// and heavy chats.
  enum MacBench {
    private static let defaults = UserDefaults.standard
    private static let iterations = 5

    static func start() {
      guard let scenario = defaults.string(forKey: "VisorBench"), let out = defaults.string(forKey: "VisorBenchOut")
      else { return }

      try? Data("\(getpid())".utf8).write(to: URL(filePath: "\(out).pid"))
      RequestTally.start()
      BenchWindow.keepFromTiling()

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
      let window = try await BenchWindow.main()
      let openedAtSize = try BenchWindow.size(window)
      let frames = try BenchFrames(window: window)
      let chats = defaults.integer(forKey: "VisorBenchChatsShown")
      let shown = try await relaunched(scenario, chats, window, frames)
      var report: [String: Any] = ["launch": try await launch(frames, openedAtSize)]

      try await BenchWindow.bringToFront(window)

      let script = BenchScript(window: window, frames: frames)

      switch scenario {
      case "launch": report["suites"] = BenchSuites.all
      case "busy-launch": report["busy"] = try await busyLaunch(script)
      case "leave":
        if chats == 1 { try await script.open(try chat("VisorBenchChat")) }

        try await frames.until("The chats to leave open didn't show.") {
          BenchWindow.transcripts(in: window).count >= chats
        }
        try await script.rest(1)
      case "relaunch": report["relaunch"] = ["shownMs": shown]
      case "idle": report["idle"] = try await idle(window, script)
      case "browse": report["browse"] = try await browse(script)
      case "visits": report["visits"] = try await script.visits(heavy: try chat("VisorBenchHeavyChat"))
      case "navigation", "busy-navigation":
        let stream = scenario == "navigation" ? nil : defaults.string(forKey: "VisorBenchStreamKey")

        if stream != nil {
          try await frames.until("The busy layout didn't show all its panes.", within: 60) { script.busyShown }
        }

        (report["navigation"], report["failures"], report["footprint"]) = try await script.navigation(stream: stream)
      case "soak":
        report["soak"] = try await script.soak([try chat("VisorBenchChat"), try chat("VisorBenchHeavyChat")])
      case "browser", "browser-unblocked":
        report["browser"] = try await script.browser(page: try page(), blocks: scenario == "browser")
      case "browser-media":
        report["media"] = try await script.browserMedia(page: try page())
      case "mention-check":
        let checked = try await MentionCheck(script, in: try chat("VisorBenchChat")).run()

        report["mentions"] = checked

        if let failed = checked["failed"] as? Int, failed > 0 {
          report["failure"] = "\(failed) of the mention check's steps failed."
        }
      case "mention-look":
        report["mentions"] = try await script.mentionLook(in: try chat("VisorBenchHeavyChat"))
      case "new-chat-look":
        let looked = try await script.newChatLook()

        report["newChat"] = looked

        if let failed = looked["failed"] as? Int, failed > 0 {
          report["failure"] = "\(failed) of the new chats opened without the caret in their message box."
        }
      case "editor":
        let checked = try await EditorCheck.run(window, frames)

        report["editor"] = checked
        report["failure"] = checked["failure"]
      case "editor-look":
        let looked = try await EditorCheck.look(window, frames)

        report["editor"] = looked
        report["failure"] = looked["failure"]
      default:
        guard
          let steps = BenchSuites.steps(
            scenario, script, long: try chat("VisorBenchChat"), heavy: try chat("VisorBenchHeavyChat"),
            stream: defaults.string(forKey: "VisorBenchStreamKey"))
        else { throw BenchFailure("-VisorBench \(scenario) isn't a scenario.") }

        (report["steps"], report["failures"]) = await measure(steps, script)
      }

      report["display"] = [
        "nominalHz": window.screen?.maximumFramesPerSecond ?? 0, "refreshMs": frames.refresh * 1000,
        "width": window.frame.width, "height": window.frame.height,
      ]

      return report
    }

    /// `StartupTimeline`'s marks for the launch, in milliseconds since the kernel started the process, and its longest
    /// main-thread stretch, once the dashboard has the demo's rows and every piece is mounted.
    private static func launch(_ frames: BenchFrames, _ openedAtSize: Bool) async throws -> [String: Any] {
      let app = AppModel.shared

      try await frames.until("Home showed no demo row.", within: 90) {
        !app.connecting && app.dashboard != nil && !app.live.needs.rows.isEmpty
      }
      let named = [
        "firstFrameMs": "firstFrame", "contentMs": "content", "interactiveMs": "interactive", "sidebarMs": "sidebar",
        "composerMs": "composer", "allMountedMs": "allMounted",
      ]

      try await frames.until("Visor never mounted its last piece.") {
        StartupTimeline.longestPass != nil && named.values.allSatisfy { StartupTimeline.marked($0) != nil }
      }

      guard let longest = StartupTimeline.longestPass else {
        throw BenchFailure("The startup timeline lost its longest pass.")
      }

      let marks = named.compactMapValues { StartupTimeline.marked($0) }

      return (marks as [String: Any]).merging(["longestPassMs": longest, "openedAtSize": openedAtSize]) { $1 }
    }

    /// When a launch showed the chats the last one was left on, none of which Home stands in for.
    private static func relaunched(
      _ scenario: String, _ chats: Int, _ window: NSWindow, _ frames: BenchFrames
    ) async throws -> Double {
      guard scenario == "relaunch" else { return 0 }

      try await frames.until("The launch didn't open the \(chats) chats left open.") {
        BenchWindow.transcripts(in: window).count >= chats
      }

      return StartupTimeline.sinceLaunch
    }

    private static func measure(_ steps: [BenchStep], _ script: BenchScript) async -> ([String: Any], [String: String])
    {
      var measured: [String: Any] = [:]
      var failures: [String: String] = [:]

      for step in steps {
        do {
          let samples =
            if let first = try? await repeating(step, script) { first } else { try await repeating(step, script) }

          measured[step.name] = step.limits.report(samples)
        } catch {
          failures[step.name] = error.localizedDescription
        }
      }

      return (measured, failures)
    }

    // oxlint-disable-next-line visor/comments -- a tiling window manager may resize a new window after it first shows
    /// A step's iterations, taken again once if something resized the window while they ran, as a tiling window
    /// manager can a while after the window opens.
    private static func repeating(_ step: BenchStep, _ script: BenchScript) async throws -> [[String: Any]] {
      for _ in 0..<2 {
        if try !BenchWindow.size(script.window) { try await script.rest(0.5) }

        try await step.prepare()
        _ = try await step.run()

        var samples: [[String: Any]] = []

        for _ in 0..<iterations {
          try await script.rest(0.5)
          try await step.prepare()
          samples.append(try await step.run().report)
        }

        if try BenchWindow.size(script.window) { return samples }
      }

      let frame = NSStringFromRect(script.window.frame)
      let screen = NSStringFromRect(script.window.screen?.visibleFrame ?? .zero)

      throw BenchFailure("Something left the window at \(frame) twice, on a screen with \(screen).")
    }

    /// When the busy layout showed every pane, then its CPU time and footprint at rest with all of it open.
    private static func busyLaunch(_ script: BenchScript) async throws -> [String: Any] {
      try await script.frames.until("The busy layout didn't show all its panes.", within: 60) { script.busyShown }

      let shown = StartupTimeline.sinceLaunch

      try await script.rest(3)

      let cpu = BenchUsage.cpu

      try await script.rest(10)

      return ["layoutMs": shown, "cpuMs": BenchUsage.cpu - cpu, "footprint": BenchUsage.footprint]
    }

    static func chat(_ argument: String) throws -> String {
      guard let title = defaults.string(forKey: argument) else { throw BenchFailure("-\(argument) names no chat.") }

      return title
    }

    private static func page() throws -> URL {
      guard let page = defaults.string(forKey: "VisorBenchPage").flatMap(URL.init) else {
        throw BenchFailure("-VisorBenchPage names no page.")
      }

      return page
    }

    private static func idle(_ window: NSWindow, _ script: BenchScript) async throws -> [String: Any] {
      func windows(of seconds: Double = 10, before: () async throws -> Void = {}) async throws -> [[String: Double]] {
        try await script.rest(3)

        var readings: [[String: Double]] = []

        for _ in 0..<iterations {
          try await before()

          let (cpu, wakeups) = (BenchUsage.cpu, BenchUsage.wakeups)

          try await script.rest(seconds)
          readings.append(["cpuMs": BenchUsage.cpu - cpu, "wakeups": BenchUsage.wakeups - wakeups])
        }

        return readings
      }

      guard let key = defaults.string(forKey: "VisorBenchStreamKey") else {
        throw BenchFailure("-VisorBenchStreamKey names no chat.")
      }

      let visible = try await windows()
      let running = try await windows(of: 6) { try await script.restartStream(key) }

      try await script.stopStream(key)

      let cover = try await BenchWindow.cover(window)
      let occluded = try await windows()

      cover.close()

      return ["visible": visible, "running": running, "occluded": occluded]
    }

    private static func browse(_ script: BenchScript) async throws -> [String: Any] {
      try await script.show([.work])
      try await script.rest(1.5)

      for argument in ["VisorBenchChat", "VisorBenchHeavyChat"] {
        try await script.open(try chat(argument))
        _ = try await script.scrollTranscript(for: 2, speed: BenchScript.fast)
      }

      try await script.show([])
      try await script.rest(2)

      return ["footprint": BenchUsage.footprint, "peak": BenchUsage.peakFootprint]
    }
  }
#endif
