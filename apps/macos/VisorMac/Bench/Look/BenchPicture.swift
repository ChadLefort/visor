#if DEBUG
  import AppKit

  extension BenchScript {
    // oxlint-disable-next-line visor/comments -- screencapture must run outside the app to see the window as shown
    /// Asks whatever launched the check for a picture of the window, and goes on without one after five seconds.
    func picture(_ name: String) async {
      guard let out = UserDefaults.standard.string(forKey: "VisorBenchOut") else { return }

      let request = out + ".shot"
      let picture = "\(out).\(name.replacing(" ", with: "-")).png"

      try? Data("\(window.windowNumber) \(picture)".utf8).write(to: URL(filePath: request))

      for _ in 0..<50 where FileManager.default.fileExists(atPath: request) { try? await rest(0.1) }

      try? FileManager.default.removeItem(atPath: request)
    }
  }
#endif
