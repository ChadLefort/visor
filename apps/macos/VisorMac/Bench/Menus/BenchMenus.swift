#if DEBUG
  import AppKit
  import VisorKit

  extension BenchSuites {
    static func menus(_ script: BenchScript, heavy: String) -> [BenchStep] {
      [
        BenchStep("event form", .settling(), prepare: showing(script, Place.calendar.path)) {
          try await script.openForm("New event")
        },
        BenchStep("cron editor", .settling(), prepare: showing(script, Place.bot.path)) {
          try await script.openWindow("New cron")
        },
        BenchStep("branch menu", .settling(), prepare: script.openGitDrawer) { try await script.openBranchMenu() },
        BenchStep("git drawer tab", .settling(), prepare: script.openGitDrawer) { try await script.switchGitTab() },
        BenchStep("sidebar right-click menu", .settling(), prepare: showing(script, Place.work.path)) {
          try await script.openRowMenu()
        },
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
    private static let pagesClicked = 4
    private static let rowHeight: CGFloat = 38
    private static let rowGap: CGFloat = 2
    private static let titleHeights: ClosedRange<CGFloat> = 13...20

    func openRowMenu() async throws -> BenchSample {
      try await seeFinishedChats()

      let chat = try await clickedChats()[0]

      return try await openMenu("A right-clicked chat", at: try await chatPoint(chat.id), by: .rightMouseDown)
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
      try await rest(1.5)
    }

    func clickThroughSettings() async throws -> BenchSample {
      var sample = BenchSample(frames: [], stalls: [])

      for (page, point) in try settingsPages().dropFirst().prefix(Self.pagesClicked) {
        sample =
          sample + (try await click(page, [BenchClick(point: point) { Self.settingsPage == page }], shown: { true }))
      }

      return sample
    }

    // oxlint-disable-next-line visor/comments -- SwiftUI leaves the sidebar out of its window's accessibility tree
    /// Settings' own pages in its sidebar, placed from the rows it lists: what the list's height leaves for each
    /// group's title has to be a line of text, or the list isn't the one the app describes.
    private func settingsPages() throws -> [(page: String, point: CGPoint)] {
      let groups = SettingsModel().groups(app).filter { !$0.rows.isEmpty }
      let rows = groups.flatMap(\.rows)
      let lists = BenchWindow.scrollers(in: window, within: column).compactMap(\.documentView)

      guard let list = lists.max(by: { $0.frame.height < $1.frame.height }) else {
        throw BenchFailure("Settings shows no sidebar.")
      }

      let spaces = CGFloat(groups.count + rows.count - 1) * Self.rowGap + CGFloat(groups.count - 1) * Space.lg
      let taken = CGFloat(rows.count) * Self.rowHeight + CGFloat(groups.count) * Space.xs + spaces + Space.xxxl
      let title = (list.frame.height - taken) / CGFloat(groups.count)

      guard Self.titleHeights.contains(title) else {
        throw BenchFailure(
          "Settings' sidebar is \(Int(list.frame.height)) pt tall, not what \(rows.count) rows in \(groups.count) groups take."
        )
      }

      var pages: [(page: String, point: CGPoint)] = []
      var top: CGFloat = 0

      for (index, group) in groups.enumerated() {
        top += (index == 0 ? 0 : Space.lg) + title + Space.xs + Self.rowGap

        for row in group.rows {
          let middle = CGPoint(x: list.bounds.midX, y: top + Self.rowHeight / 2)

          if row.page == nil { pages.append((row.id, list.convert(middle, to: nil))) }

          top += Self.rowHeight + Self.rowGap
        }
      }

      return pages
    }

    private static var settingsPage: String? { UserDefaults.standard.string(forKey: "settings.page") }
  }
#endif
