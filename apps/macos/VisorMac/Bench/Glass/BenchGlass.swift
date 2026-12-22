#if DEBUG
  import AppKit
  import VisorKit

  extension BenchSuites {
    static func glass(_ script: BenchScript, heavy: String) -> [BenchStep] {
      GlassLevel.allCases.flatMap { level in
        let prepare = {
          if GlassLook.shared.level != level {
            GlassLook.shared.level = level
            try await script.rest(1)
          }

          try await opening(script, heavy)()
        }

        return [
          BenchStep("scroll heavy chat on \(level.rawValue) glass", prepare: prepare) {
            try await script.drawn { try await script.scrollTranscript(for: 3, speed: BenchScript.fast) }
          },
          BenchStep("drawer toggle on \(level.rawValue) glass", .settling(), prepare: prepare) {
            try await script.drawn { try await script.toggleDrawer(on: .details) }
          },
        ]
      }
    }
  }

  extension BenchScript {
    // oxlint-disable-next-line visor/comments -- WindowServer composites glass, and its blur runs on the GPU, neither in the app's process
    /// A step with the milliseconds of CPU WindowServer took and the share of the GPU in use while it ran.
    func drawn(_ step: () async throws -> BenchSample) async throws -> BenchSample {
      let server = try BenchRenderServer()
      let started = CACurrentMediaTime()
      let before = try server.cpu
      var sample = try await step()
      let seconds = CACurrentMediaTime() - started

      sample.readings["render server cpu"] = (try server.cpu - before) / seconds
      sample.readings["gpu use"] = server.stop()

      return sample
    }
  }
#endif
