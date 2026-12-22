#if DEBUG
  import AppKit
  import VisorKit

  extension BenchSuites {
    static func menus(_ script: BenchScript, heavy: String) -> [BenchStep] {
      [
        BenchStep("model picker", .settling(), prepare: opening(script, heavy)) {
          try await script.openWindow("Model ")
        },
        BenchStep("event form", .settling(), prepare: showing(script, Place.calendar.path)) {
          try await script.openWindow("New event")
        },
        BenchStep("cron editor", .settling(), prepare: showing(script, Place.bot.path)) {
          try await script.openWindow("New cron")
        },
        BenchStep("sidebar right-click menu", .settling(), prepare: showing(script, Place.work.path)) {
          try await script.openRowMenu()
        },
        BenchStep("branch menu", .settling(), prepare: script.openGitDrawer) { try await script.openBranchMenu() },
        BenchStep("git drawer tab", .settling(), prepare: script.openGitDrawer) { try await script.switchGitTab() },
      ]
    }

    static func settings(_ script: BenchScript) -> [BenchStep] {
      [
        BenchStep("click through settings", .settling(), prepare: script.openSettings) {
          try await script.clickThroughSettings()
        }
      ]
    }
  }

  extension BenchScript {
    private static let checkout = "TEST-429"

    func openRowMenu() async throws -> BenchSample {
      try await seeFinishedChats()

      let chat = try await clickedChats()[0]

      return try await openMenu("A chat's row", at: try await chatPoint(chat.id), by: .rightMouseDown)
    }

    func openGitDrawer() async throws {
      UserDefaults.standard.set(ConversationTab.changes.rawValue, forKey: ConversationTab.storageKey)
      UserDefaults.standard.set(true, forKey: Self.drawer)

      if app.path.last != .conversation(Self.checkout) {
        try await show([])
        app.showConversation(Self.checkout)
      }

      try await frames.until("The drawer showed no branch.") { [window] in
        BenchWindow.element("git-branch", in: window) != nil
      }
      try await rest(0.5)
    }

    func openBranchMenu() async throws -> BenchSample {
      guard let frame = BenchWindow.element("git-branch", in: window)?.accessibilityFrame?() else {
        throw BenchFailure("The drawer shows no branch.")
      }

      return try await openMenu(
        "The branch", at: window.convertPoint(fromScreen: CGPoint(x: frame.midX, y: frame.midY)))
    }

    func switchGitTab() async throws -> BenchSample {
      let show = { (tab: ConversationTab) in UserDefaults.standard.set(tab.rawValue, forKey: ConversationTab.storageKey)
      }
      let listed = { [window] in BenchWindow.element("commit:", in: window) != nil }
      let history = try await frames.timed(
        "History listed no commit.", until: listed, act: { show(.history) })
      let changes = try await frames.timed(
        "Changes didn't come back.", until: { !listed() }, act: { show(.changes) })

      return history + changes
    }

    func openSettings() async throws {
      app.showSettings()
      _ = try await control("Appearance")
      try await rest(0.6)
    }

    func clickThroughSettings() async throws -> BenchSample {
      var sample = BenchSample(frames: [], stalls: [])

      for page in ["General", "Appearance", "Keyboard", "Authentication"] {
        let point = try await control(page)

        sample =
          sample + (try await click(page, [BenchClick(point: point) { Self.settingsPage == page }], shown: { true }))
      }

      return sample
    }

    private static var settingsPage: String? { UserDefaults.standard.string(forKey: "settings.page") }
  }
#endif
