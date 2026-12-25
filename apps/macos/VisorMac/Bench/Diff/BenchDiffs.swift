#if DEBUG
  import AppKit
  import VisorKit

  extension BenchSuites {
    // oxlint-disable-next-line visor/comments -- the demo's --long-lists adds this pull request
    /// The Files of the demo's pull request with 300 files and 18,000 lines.
    private static let largeDiff = Route.pullFiles("aperture/test-chambers", 1300)

    static func diffs(_ script: BenchScript) -> [BenchStep] {
      [BenchStep("open large diff", .settling(time: 850)) { try await script.openDiff(largeDiff) }]
        + [("", DiffLayout.unified, 250.0, 550.0), (" side by side", .split, 500, 800)].flatMap {
          name, layout, scrolling, stepping in
          let shown = {
            UserDefaults.standard.set(layout.rawValue, forKey: DiffLayout.pullKey)
            try await showing(script, [largeDiff])()
          }

          return [
            BenchStep("scroll large diff\(name)", .init(hitch: scrolling), prepare: shown) {
              try await script.scrollDiff()
            },
            BenchStep("step through large diff files\(name)", .init(hitch: stepping), prepare: shown) {
              try await script.stepFiles()
            },
            BenchStep("large diff window resize\(name)", prepare: shown) { await script.resize() },
          ]
        }
    }
  }

  extension BenchScript {
    private static let largeDiffRoom: CGFloat = 20_000
    private static let steps = 10
    private static let stepEvery = 0.4

    func openDiff(_ route: Route) async throws -> BenchSample {
      try await show([])
      try await rest(0.5)

      return try await frames.timed(
        "The diff didn't open.",
        until: { [window] in BenchWindow.pageList(in: window).map(BenchWindow.room) ?? 0 > Self.largeDiffRoom },
        act: { self.app.show([route]) })
    }

    func scrollDiff() async throws -> BenchSample {
      let list = try await settledList { [window] in BenchWindow.pageList(in: window) }

      return try await wheel(list, for: 3, speed: Self.fast, back: false)
    }

    func stepFiles() async throws -> BenchSample {
      let list = try await settledList { [window] in BenchWindow.pageList(in: window) }

      guard let keys = PaneStore.shared.active.values.diffKeys else {
        throw BenchFailure("The diff doesn't take the keys for the next file.")
      }

      let start = list.contentView.bounds.minY
      var stepped = 0
      let sample = await frames.sample { elapsed in
        if stepped < Self.steps, elapsed >= Double(stepped) * Self.stepEvery {
          keys.stepFile(1)
          stepped += 1
        }

        return elapsed < Double(Self.steps + 1) * Self.stepEvery
      }

      guard list.contentView.bounds.minY > start else { throw BenchFailure("The diff stayed on its file.") }

      return sample
    }
  }
#endif
