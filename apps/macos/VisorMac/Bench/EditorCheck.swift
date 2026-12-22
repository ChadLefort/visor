#if DEBUG
  import AppKit
  import VisorKit

  // oxlint-disable-next-line visor/comments -- the bench's driver answers the check's .find and .shot requests
  /// The bench's `editor` script, against a demo started with `--code-files`: the app works the Code place as a
  /// person does, with clicks on the tree, tabs and rail and keys pressed in the editor, and after each step checks
  /// that the editor shows its file and that clicks still reach the rail and the tree. `tooling/ios/mac-bench.ts`
  /// answers the accessibility lookups and window captures it asks for beside `-VisorBenchOut`.
  enum EditorCheck {
    static func run(_ window: NSWindow, _ frames: BenchFrames) async throws -> [String: Any] {
      guard let out = UserDefaults.standard.string(forKey: "VisorBenchOut") else {
        throw BenchFailure("The editor check has no -VisorBenchOut.")
      }

      aside(window)

      var report = await EditorCheckRun(window: window, frames: frames, out: out).all()

      if report["failure"] == nil, let failed = report["failed"] as? Int, failed > 0 {
        report["failure"] = "\(failed) of the editor check's steps failed."
      }

      return report
    }

    // oxlint-disable-next-line visor/comments -- the owner's backend is looked at only, never changed
    /// The `editor-look` script, for a real backend that must stay as it is: in the folder `-VisorBenchFolder`
    /// names, it opens the files `-VisorBenchFiles` lists (comma separated) from the tree and checks each shows, with
    /// no typing, saving or settings changed.
    static func look(_ window: NSWindow, _ frames: BenchFrames) async throws -> [String: Any] {
      let defaults = UserDefaults.standard

      guard let out = defaults.string(forKey: "VisorBenchOut"),
        let folder = defaults.string(forKey: "VisorBenchFolder"),
        let files = defaults.string(forKey: "VisorBenchFiles")?.split(separator: ",").map(String.init)
      else { throw BenchFailure("The editor look needs -VisorBenchOut, -VisorBenchFolder and -VisorBenchFiles.") }

      aside(window)

      var report = await EditorCheckRun(window: window, frames: frames, out: out).look(in: folder, at: files)

      if report["failure"] == nil, let failed = report["failed"] as? Int, failed > 0 {
        report["failure"] = "\(failed) of the editor look's steps failed."
      }

      return report
    }
  }

  extension EditorCheck {
    // oxlint-disable-next-line visor/comments -- AppKit gives a click on a window of an inactive app to activation, and WebKit hides an occluded page
    /// The check clicks and types as a person does, which AppKit and WebKit only take in the active app's key window
    /// that nothing covers, so it takes the keys, on a display other than the main one when the window fits there.
    /// The script that launched it gives them back when it ends.
    fileprivate static func aside(_ window: NSWindow) {
      let main = NSScreen.main
      let size = window.frame.size

      if let other = NSScreen.screens.first(where: {
        $0 != main && $0.visibleFrame.width >= size.width && $0.visibleFrame.height >= size.height
      }) {
        let room = other.visibleFrame

        window.setFrameOrigin(CGPoint(x: room.minX, y: room.maxY - size.height))
      }

      NSApp.activate()
      window.makeKeyAndOrderFront(nil)
    }
  }

  final class EditorCheckRun {
    let app = AppModel.shared
    let window: NSWindow
    let frames: BenchFrames
    let probe: EditorProbe
    let input: EditorInput
    let finder: BenchFinder
    private var checks: [[String: Any]] = []

    init(window: NSWindow, frames: BenchFrames, out: String) {
      self.window = window
      self.frames = frames
      probe = EditorProbe(window: window, out: out)
      input = EditorInput(window: window)
      finder = BenchFinder(window: window, out: out)
    }

    var session: CodeSession { CodeSession.focused }

    // oxlint-disable-next-line visor/comments -- the demo's --code-files adds web/ beside the storefront's own files
    /// Twenty files of every kind the editor opens, from the demo's storefront and the web client `--code-files`
    /// adds to it.
    static let files = [
      "README.md", "AGENTS.md", "index.html", "chambers.html", "styles/site.css", "src/chambers.ts", "src/login.ts",
      "designs/chambers-mobile.png", "web/package.json", "web/tsconfig.json", "web/README.md", "web/vite.config.ts",
      "web/src/main.tsx", "web/src/App.tsx", "web/src/ChamberCard.tsx", "web/src/chambers.json",
      "web/public/logo.svg", "web/public/turret.svg", "web/public/mockup.png", "CHANGELOG.md",
    ]

    func all() async -> [String: Any] {
      await Keyboard.shared.setVim(true, app: app)

      do {
        try await frames.until("The demo's dashboard never arrived.", within: 90) {
          !self.app.connecting && self.app.dashboard != nil
        }
        try await railTo(.code)
        try await editInApp(true)
      } catch {
        return ["failure": error.localizedDescription, "checks": checks]
      }

      for file in Self.files { await check("open \(file)", showing: file) { try await self.openFromTree(file) } }

      await check("type and save", showing: "web/NOTES.md") { try await self.typeAndSave("web/NOTES.md") }
      await check("Edit files in Visor applies to the open editor", showing: "web/NOTES.md") {
        try await self.editLive("web/NOTES.md")
      }
      // Another tab is also called README.md, so the tab strip is told apart by AGENTS.md.
      await check("switch tabs", showing: "AGENTS.md") { try await self.switchTabs(["web/src/App.tsx", "AGENTS.md"]) }
      await keyChecks()
      await check("Shift+H and Shift+L step through tabs", showing: nil) { try await self.tabKeys() }
      await check("back and forward keys", showing: "web/src/App.tsx") { try await self.backAndForward() }
      await check("swipe back and forward", showing: "web/src/App.tsx") { try await self.swipe() }
      await check("resize the window", showing: "web/src/App.tsx") { try await self.resize() }
      await check("toggle the sidebar", showing: "web/src/App.tsx") { try await self.toggleSidebar() }
      await check("switch places", showing: "web/src/App.tsx") { try await self.switchPlaces() }
      await check("Code in a pane", showing: "web/src/App.tsx") { try await self.codeInPane("web/public/logo.svg") }

      let failed = checks.filter { $0["ok"] as? Bool == false }.count

      return [
        "checks": checks, "passed": checks.count - failed, "failed": failed, "active": NSApp.isActive,
        "key": window.isKeyWindow,
      ]
    }

    func look(in folder: String, at files: [String]) async -> [String: Any] {
      do {
        try await frames.until("The dashboard never arrived.", within: 90) {
          !self.app.connecting && self.app.dashboard != nil
        }
        try await railTo(.code)

        if session.directory?.name != folder {
          guard let directory = session.directories.value?.first(where: { $0.name == folder }) else {
            throw BenchFailure("Code has no folder \(folder).")
          }

          session.pick(directory)
          try await frames.until("Code didn't open \(folder).", within: 30) {
            self.session.directory?.name == folder && self.session.editor.ready && !self.session.visibleRows.isEmpty
          }
        }
      } catch {
        return ["failure": error.localizedDescription, "checks": checks]
      }

      for file in files { await check("open \(file)", showing: file) { try await self.openFromTree(file) } }

      let failed = checks.filter { $0["ok"] as? Bool == false }.count

      return ["checks": checks, "passed": checks.count - failed, "failed": failed]
    }

    private func keyChecks() async {
      await check("⌘P opens the app's palette", showing: nil) {
        try await self.appKey("p", .command, until: { self.app.paletteOpen }, then: { !self.app.paletteOpen })
      }
      await check("⌘O opens Find file through the app", showing: nil) {
        try await self.appKey(
          "o", .command, until: { CodeFinderState.shared.open == .files }, then: { !CodeFinderState.shared.isOpen })
      }
      await check("⇧⌘F opens Search through the app", showing: nil) {
        try await self.appKey(
          "f", [.command, .shift], until: { CodeFinderState.shared.open == .grep },
          then: { !CodeFinderState.shared.isOpen })
      }
      await check("Ctrl+H and Ctrl+L move between the tree and the editor", showing: nil) {
        try await self.paneKeys()
      }
      await check("Space Space finds files in Vim normal mode", showing: nil) { try await self.leader() }
    }

    /// Runs `act`, then checks the editor shows `path` and that clicks reach the tree and the rail.
    private func check(_ name: String, showing expected: String?, _ act: () async throws -> Void) async {
      let started = ContinuousClock.now
      var entry: [String: Any] = ["name": name]

      do {
        try await act()

        let path = expected ?? session.editor.active ?? ""

        try await probe.visible(session, showing: path)
        try await clicksReach(showing: path)
        entry["ok"] = true
      } catch {
        entry["ok"] = false
        entry["error"] = error.localizedDescription
        CodeSession.dumpAll()
        _ = try? await probe.content(in: window.contentView?.bounds ?? .zero)
        try? await recover()
      }

      entry["ms"] = Int((ContinuousClock.now - started) / .milliseconds(1))
      checks.append(entry)
    }

    /// Back on Code with no dialog open, so one failed step doesn't fail every one after it.
    private func recover() async throws {
      await pageEscape()
      app.paletteOpen = false
      CodeFinderState.shared.close()

      if app.shownTab != .code { try await railTo(.code) }
    }
  }
#endif
