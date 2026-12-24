#if DEBUG
  import AppKit
  import VisorKit

  // oxlint-disable-next-line visor/comments -- -hitchSurvey is passed by the headless hitch survey script
  /// Launched with `-hitchSurvey <path>`, the app runs every step of `BenchSuites` the launch arguments allow, each
  /// `-hitchSurveyRepeats` times (3 by default), appends one JSON line per run to that file, then writes
  /// `<path>.done`. `-hitchSurveyOnly` takes comma-separated step name prefixes. `-VisorBenchChat` and
  /// `-VisorBenchHeavyChat` name the demo's long and heavy chats, as for the bench. `-hitchSurveyPause` waits that
  /// many seconds between naming a step in `<path>.step` and measuring it, so a sampler can attach first.
  enum HitchSurvey {
    static func start() {
      let defaults = UserDefaults.standard

      guard let out = defaults.string(forKey: "hitchSurvey"), !out.isEmpty else { return }

      let only = (defaults.string(forKey: "hitchSurveyOnly") ?? "").split(separator: ",").map(String.init)
      let repeats =
        defaults.object(forKey: "hitchSurveyRepeats") == nil
        ? 3 : max(defaults.integer(forKey: "hitchSurveyRepeats"), 1)

      Task {
        do {
          let window = try await BenchWindow.main()

          try await BenchWindow.bringToFront(window)

          let script = BenchScript(window: window, frames: try BenchFrames(window: window))
          let steps = try BenchSuites.all.flatMap { suite in
            BenchSuites.steps(
              suite, script, long: try MacBench.chat("VisorBenchChat"), heavy: try MacBench.chat("VisorBenchHeavyChat"),
              stream: defaults.string(forKey: "VisorBenchStreamKey")) ?? []
          }

          try await script.frames.until("The demo's dashboard never arrived.", within: 60) {
            !script.app.connecting && script.app.dashboard != nil
          }
          try await script.rest(2)

          for step in steps where only.isEmpty || only.contains(where: step.name.hasPrefix) {
            try await survey(
              step, repeats: repeats, pause: defaults.double(forKey: "hitchSurveyPause"), script, to: out)
          }
        } catch {
          append(["failure": error.localizedDescription], to: out)
        }

        FileManager.default.createFile(atPath: out + ".done", contents: nil)
      }
    }

    private static func survey(
      _ step: BenchStep, repeats: Int, pause: Double, _ script: BenchScript, to out: String
    ) async throws {
      for run in 0..<repeats {
        do {
          try await step.prepare()
          try? Data(step.name.utf8).write(to: URL(filePath: out + ".step"))
          try await script.rest(pause)

          var line = summary(try await step.run(), refreshMs: script.frames.refresh * 1000)

          line["step"] = step.name
          line["run"] = run
          append(line, to: out)
        } catch {
          append(["step": step.name, "run": run, "failed": error.localizedDescription], to: out)

          return
        }

        try await script.rest(0.4)
      }
    }

    private static func summary(_ sample: BenchSample, refreshMs: Double) -> [String: Any] {
      let sorted = sample.frames.sorted()
      let late = sample.frames.filter { $0 >= refreshMs * 1.5 }
      let walls = sample.walls.sorted()

      return [
        "frames": sample.frames.count,
        "refreshMs": round(refreshMs),
        "p50Ms": round(percentile(sorted, 0.5)),
        "p95Ms": round(percentile(sorted, 0.95)),
        "worstMs": round(sorted.last ?? 0),
        "dropped": late.reduce(0) { $0 + max(1, Int(($1 / refreshMs).rounded()) - 1) },
        "hangs": sample.stalls.count,
        "longestBusyMs": round(sample.stalls.max() ?? 0),
        "mainMs": round(sample.mainMs),
        "timeP50Ms": round(percentile(walls, 0.5)),
        "timeMaxMs": round(walls.last ?? 0),
        "bodies": sample.bodies,
        "defaultsChanged": sample.defaultsChanged.sorted(),
      ]
    }

    private static func percentile(_ sorted: [Double], _ part: Double) -> Double {
      guard !sorted.isEmpty else { return 0 }

      return sorted[min(sorted.count - 1, Int((Double(sorted.count - 1) * part).rounded()))]
    }

    private static func round(_ value: Double) -> Double { (value * 100).rounded() / 100 }

    private static func append(_ record: [String: Any], to path: String) {
      guard var line = try? JSONSerialization.data(withJSONObject: record, options: [.sortedKeys]) else { return }

      line.append(0x0A)

      if let handle = FileHandle(forWritingAtPath: path) {
        handle.seekToEndOfFile()
        handle.write(line)
        handle.closeFile()
      } else {
        FileManager.default.createFile(atPath: path, contents: line)
      }
    }
  }
#endif
