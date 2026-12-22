#if DEBUG
  import AppKit
  import VisorKit

  extension BenchScript {
    private func splitOnce() async throws {
      let store = PaneStore.shared

      guard store.shown.panes.count < 2 else { return }

      store.split(.right)
      try await rest(1)

      guard store.shown.panes.count >= 2 else { throw BenchFailure("Visor didn't split the pane.") }
    }

    /// Drives one of `PaneMotionProbe`'s pane motions with two panes open, and times its frames.
    func paneMotion(_ command: String) async throws -> BenchSample {
      try await splitOnce()

      let sample = await frames.during { await PaneMotionProbe.shared.runCommand(command) }

      guard sample.frames.count >= 5 else { throw BenchFailure("The pane probe's \(command) moved nothing.") }

      return sample
    }

    func focusPanes() async throws -> BenchSample {
      try await splitOnce()

      var sample = BenchSample(frames: [], stalls: [])

      for _ in 0..<4 {
        let before = PaneStore.shared.shown.focused

        sample =
          sample
          + (try await frames.timed(
            "The focus stayed.", settle: 0.4, until: { PaneStore.shared.shown.focused != before },
            act: { PaneStore.shared.focusOther() }))
      }

      return sample
    }

    func codeFiles() async throws -> [String] {
      if app.shownTab != .code { app.show(Place.code.path) }

      let session = CodeSession.focused
      let files = { session.visibleRows.filter { $0.kind == .file }.map(\.path) }

      do {
        try await frames.until("", within: 60) { session.editor.ready && !session.visibleRows.isEmpty }
      } catch {
        throw BenchFailure(
          "The Code editor didn't load a folder (ready \(session.editor.ready), \(session.visibleRows.count) rows).")
      }

      for folder in session.visibleRows.filter({ $0.kind == .directory && !$0.isOpen }).prefix(4)
      where files().count < 2 {
        session.toggle(folder.path)
        try await rest(0.5)
      }

      guard files().count >= 2 else {
        throw BenchFailure("The Code folder shows \(files().count) files in \(session.visibleRows.count) rows.")
      }

      return files()
    }

    private static func showing(_ path: String) -> Bool {
      guard let active = CodeSession.focused.editor.active else { return false }

      return active == path || active.hasSuffix("/\(path)")
    }

    func openFile(_ path: String) async throws -> BenchSample {
      try await frames.timed(
        "Code didn't open \(path).", within: 20, until: { Self.showing(path) },
        act: {
          CodeSession.focused.open(path)
        })
    }

    func switchFile(to path: String) async throws -> BenchSample {
      try await frames.timed(
        "Code didn't switch to \(path).", within: 10, until: { Self.showing(path) },
        act: {
          CodeSession.focused.editor.openTab(path)
        })
    }

    func findFile() async throws -> BenchSample {
      _ = try await codeFiles()

      let openSample = try await frames.timed(
        "Find file didn't take the keys.",
        until: { [window] in CodeFinderState.shared.open == .files && window.firstResponder is NSTextView },
        act: { CodeFinderState.shared.show(.files) })

      let typeSample = try await press("app.ts")

      CodeFinderState.shared.close()
      try await frames.until("Find file stayed open.") { !CodeFinderState.shared.isOpen }
      try await rest(0.3)

      return openSample + typeSample
    }
  }
#endif
