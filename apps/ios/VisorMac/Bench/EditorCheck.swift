#if DEBUG
  import AppKit
  import VisorKit

  // oxlint-disable-next-line visor/comments -- -editorCheck is passed by tooling/ios/mac-editor-check.ts
  /// Launched with `-editorCheck <path>` against a demo started with `--code-files`, the app works the Code place
  /// as a person does, with clicks on the tree, tabs and rail and keys pressed in the editor, and after each step
  /// checks that the editor shows its file and that clicks still reach the rail and the tree. It writes each step's
  /// result to `<path>` as JSON, then `<path>.done`. `EditorProbe` asks for its window captures in `<path>.shot`.
  enum EditorCheck {
    static func start() {
      guard let out = UserDefaults.standard.string(forKey: "editorCheck"), !out.isEmpty else { return }

      Task {
        var report: [String: Any]

        do {
          let window = try await BenchWindow.main()
          let run = EditorCheckRun(window: window, frames: try BenchFrames(window: window), out: out)

          report = await run.all()
        } catch {
          report = ["failure": error.localizedDescription]
        }

        try? JSONSerialization.data(withJSONObject: report, options: [.prettyPrinted]).write(to: URL(filePath: out))
        FileManager.default.createFile(atPath: out + ".done", contents: nil)
      }
    }
  }

  final class EditorCheckRun {
    let app = AppModel.shared
    let window: NSWindow
    let frames: BenchFrames
    let probe: EditorProbe
    let input: EditorInput
    private var checks: [[String: Any]] = []

    init(window: NSWindow, frames: BenchFrames, out: String) {
      self.window = window
      self.frames = frames
      probe = EditorProbe(window: window, out: out)
      input = EditorInput(window: window)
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
      InAppEditorStore.shared.settings.inApp = true

      do {
        try await frames.until("The demo's dashboard never arrived.", within: 90) {
          !self.app.connecting && self.app.dashboard != nil
        }
        try await railTo(.code)
      } catch {
        return ["failure": error.localizedDescription, "checks": checks]
      }

      for file in Self.files { await check("open \(file)", showing: file) { try await self.openFromTree(file) } }

      await check("type and save", showing: "web/NOTES.md") { try await self.typeAndSave("web/NOTES.md") }
      await check("switch tabs", showing: "README.md") { try await self.switchTabs(["web/src/App.tsx", "README.md"]) }
      await keyChecks()
      await check("back and forward keys", showing: "web/src/App.tsx") { try await self.backAndForward() }
      await check("swipe back and forward", showing: "web/src/App.tsx") { try await self.swipe() }
      await check("resize the window", showing: "web/src/App.tsx") { try await self.resize() }
      await check("toggle the sidebar", showing: "web/src/App.tsx") { try await self.toggleSidebar() }
      await check("switch places", showing: "web/src/App.tsx") { try await self.switchPlaces() }
      await check("Code in a pane", showing: "web/src/App.tsx") { try await self.codeInPane("web/public/logo.svg") }

      let failed = checks.filter { $0["ok"] as? Bool == false }.count

      return ["checks": checks, "passed": checks.count - failed, "failed": failed]
    }

    private func keyChecks() async {
      await check("⌘P opens the app's palette", showing: "README.md") {
        try await self.appKey("p", .command, until: { self.app.paletteOpen }, then: { !self.app.paletteOpen })
      }
      await check("⌘O opens Find file through the app", showing: "README.md") {
        try await self.appKey("o", .command, until: { self.session.editor.dialog }, then: { !self.session.editor.dialog })
      }
      await check("⇧⌘F opens Search through the app", showing: "README.md") {
        try await self.appKey(
          "f", [.command, .shift], until: { self.session.editor.dialog }, then: { !self.session.editor.dialog })
      }
      await check("Ctrl+H and Ctrl+L move between the tree and the editor", showing: "README.md") {
        try await self.paneKeys()
      }
      await check("Space Space finds files in Vim normal mode", showing: "README.md") { try await self.leader() }
    }

    /// Runs `act`, then checks the editor shows `path` and that clicks reach the tree and the rail.
    private func check(_ name: String, showing path: String, _ act: () async throws -> Void) async {
      let started = ContinuousClock.now
      var entry: [String: Any] = ["name": name]

      do {
        try await act()
        try await probe.visible(session, showing: path)
        try await clicksReach(showing: path)
        entry["ok"] = true
      } catch {
        entry["ok"] = false
        entry["error"] = error.localizedDescription
        try? await recover()
      }

      entry["ms"] = Int((ContinuousClock.now - started) / .milliseconds(1))
      checks.append(entry)
    }

    /// Back on Code with no dialog open, so one failed step doesn't fail every one after it.
    private func recover() async throws {
      await input.press("Escape")
      app.paletteOpen = false

      if app.shownTab != .code { try await railTo(.code) }
    }
  }
#endif
