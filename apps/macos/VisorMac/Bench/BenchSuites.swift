#if DEBUG
  import Foundation
  import VisorKit

  // oxlint-disable-next-line visor/comments -- the budgets come from readings on mac-m1
  /// What a step's readings are held to. `hitch` is the most hitch time it may take per second, whatever the
  /// display's refresh, and `time` the most milliseconds to the frame that shows what it did: 1.5 times mac-m1's
  /// slowest iteration, rounded up to 50, at least 200 ms/s of hitch and 150 ms of time. A step that can hitch nearly
  /// every frame has no budget. A step that `settles` acts once and waits, so one stall more or less moves all its
  /// readings and only its budgets gate. One that `answers` should show its result on the next frame.
  struct BenchLimits {
    var hitch: Double?
    var time: Double?
    var settles = false
    var answers = false

    static func settling(hitch: Double? = nil, time: Double? = nil) -> BenchLimits {
      BenchLimits(hitch: hitch, time: time, settles: true)
    }

    func report(_ samples: [[String: Any]]) -> [String: Any] {
      var report: [String: Any] = ["settles": settles, "answers": answers, "samples": samples]

      report["hitchBudget"] = hitch
      report["timeBudget"] = time

      return report
    }
  }

  struct BenchStep {
    let name: String
    let limits: BenchLimits
    let prepare: () async throws -> Void
    let run: () async throws -> BenchSample

    init(
      _ name: String, _ limits: BenchLimits = BenchLimits(), prepare: @escaping () async throws -> Void = {},
      _ run: @escaping () async throws -> BenchSample
    ) {
      self.name = name
      self.limits = limits
      self.prepare = prepare
      self.run = run
    }
  }

  /// The bench's one catalog of steps, by suite: `MacBench` runs a suite's steps in one process, in order, and
  /// `HitchSurvey` runs every suite the launch arguments allow.
  enum BenchSuites {
    static let all = [
      "frames", "shaped", "places", "lists", "panes", "code", "busy", "sidebars", "chats", "layout", "glass", "menus",
      "settings", "servers", "writing", "mentions",
    ]

    static func steps(
      _ suite: String, _ script: BenchScript, long: String, heavy: String, stream: String?
    )
      -> [BenchStep]?
    {
      switch suite {
      case "busy": stream.map { busy(script, stream: $0) }
      case "shaped": shaped(script)
      case "frames": chat(script, long: long, heavy: heavy)
      case "places": places(script)
      case "lists": lists(script)
      case "panes": panes(script) + paneKeys(script, chat: long)
      case "code": code(script)
      case "sidebars": sidebars(script)
      case "chats": chats(script, long: long, heavy: heavy)
      case "layout": tabs(script) + paneMoves(script)
      case "glass": glass(script, heavy: heavy)
      case "menus": menus(script, heavy: heavy)
      case "settings": settings(script)
      case "servers": servers(script)
      case "writing": writing(script, heavy: heavy)
      case "mentions": mentions(script, heavy: heavy)
      default: nil
      }
    }

    private static func chat(_ script: BenchScript, long: String, heavy: String) -> [BenchStep] {
      let scrolls = [("long", long, 550.0), ("heavy", heavy, 350)].flatMap { name, title, hitch in
        [("", BenchScript.fast, hitch), (" slow", BenchScript.slow, 200)].map { pace, speed, hitch in
          BenchStep("scroll \(name) chat\(pace)", .init(hitch: hitch), prepare: opening(script, title)) {
            try await script.scrollTranscript(for: 3, speed: speed)
          }
        }
      }
      let inHeavy = opening(script, heavy)
      let reading = {
        try await script.useVim(true)
        try await inHeavy()
      }
      let plain = { try await script.useVim(false) }
      let climbed = {
        try await script.useVim(true)
        try await opening(script, long)()
        try await script.climb()
      }

      return [
        BenchStep("open conversation", .settling(time: 1300)) { try await script.openTimed(heavy) },
        BenchStep("back to chat", .settling(time: 1300)) { try await script.backToChat(heavy) },
      ] + scrolls + [
        BenchStep("vim line keys", .init(hitch: 200), prepare: reading) { try await script.holdLineKeys() },
        BenchStep("vim page keys", .init(hitch: 200), prepare: reading) { try await script.holdPageKeys() },
        BenchStep("vim page down long chat", prepare: climbed) { try await script.holdPageDown() },
        BenchStep("drawer toggle", .settling(hitch: 700, time: 150), prepare: inHeavy) {
          try await script.toggleDrawer(on: .details)
        },
        BenchStep("history drawer toggle", .settling(hitch: 750, time: 150), prepare: inHeavy) {
          try await script.toggleDrawer(on: .history)
        },
        BenchStep("open commit", .settling()) { try await script.openCommit() },
        BenchStep("drawer drag", prepare: opening(script, long)) { try await script.dragDrawer() },
        BenchStep("chat sidebar toggle", .settling(hitch: 600, time: 200), prepare: inHeavy) {
          try await script.toggleSidebar()
        },
        BenchStep("chat window resize", prepare: inHeavy) { await script.resize() },
        BenchStep("streaming", .init(hitch: 450)) { try await script.stream(into: try await script.opened(long)) },
        BenchStep("typing", .init(hitch: 850, time: 150, answers: true), prepare: plain) {
          try await script.type(into: try await script.opened(long))
        },
        BenchStep("typing while a command prints", .init(answers: true)) {
          try await script.typeWhileACommandPrints(in: try await script.opened(long))
        },
        BenchStep("streaming long paragraphs") {
          try await script.stream(into: try await script.opened(long), asking: "Explain it in long paragraphs.")
        },
      ]
    }

    private static func places(_ script: BenchScript) -> [BenchStep] {
      [
        BenchStep("palette open", .settling(hitch: 800, time: 250)) { try await script.openPalette() },
        BenchStep("palette switch", .settling(hitch: 550, time: 350)) {
          try await script.switchFromPalette(to: .todos)
        },
        BenchStep("palette typing", .init(hitch: 900, time: 150, answers: true)) { try await script.typeInPalette() },
        BenchStep("palette typing matches", .init(answers: true)) { try await script.typeMatchesInPalette() },
        BenchStep("sidebar toggle", .settling(hitch: 350, time: 200), prepare: showing(script, Place.chats.path)) {
          try await script.toggleSidebar()
        },
        BenchStep("sidebar toggle interrupted", .settling(), prepare: showing(script, Place.calendar.path)) {
          try await script.toggleSidebarInterrupted()
        },
        BenchStep("home sidebar toggle", .settling(hitch: 300, time: 200), prepare: showing(script, [])) {
          try await script.toggleSidebar()
        },
        BenchStep("tab switch", .settling(hitch: 400, time: 200)) { try await script.switchTabs() },
        BenchStep("jira window resize", prepare: showing(script, Place.jira.path)) {
          await script.resize()
        },
      ]
    }

    // oxlint-disable-next-line visor/comments -- the demo's --long-lists seeds the archived chats, todos, Jira and GitHub rows
    /// The long lists, from the demo's `--long-lists` rows, each scrolled fast the whole way.
    private static func lists(_ script: BenchScript) -> [BenchStep] {
      let pages: [(String, [Route])] = [
        ("archived chats", Place.chats.path + [.archived]), ("todos", Place.todos.path), ("jira", Place.jira.path),
        ("github", Place.github.path),
      ]

      return pages.map { name, routes in
        BenchStep("scroll \(name) list", prepare: showing(script, routes)) { try await script.scrollList() }
      } + [
        BenchStep("scroll jira ticket", prepare: showing(script, Place.jira.path + [.jiraIssue(ticket)])) {
          guard let page = BenchWindow.pageList(in: script.window) else {
            throw BenchFailure("The ticket had no page to scroll.")
          }

          return await script.scroll(page, for: 3, speed: BenchScript.fast)
        },
        BenchStep("open large diff", .settling()) { try await script.openDiff(largeDiff) },
        BenchStep("scroll large diff", prepare: showing(script, [largeDiff])) { try await script.scrollList() },
      ]
    }

    private static let largeDiff = Route.pullFiles("aperture/test-chambers", 1300)

    // oxlint-disable-next-line visor/comments -- -VisorBenchTicket names another ticket for a survey against a real backend
    /// The large demo ticket, or the one `-VisorBenchTicket` names.
    private static var ticket: String { UserDefaults.standard.string(forKey: "VisorBenchTicket") ?? "LAB-460" }

    private static func panes(_ script: BenchScript) -> [BenchStep] {
      let onePage = { try await script.arrange(tabs: 1, panes: 1) }

      return [
        BenchStep("pane divider drag", .init(hitch: 200)) { try await script.dragDivider() },
        BenchStep("maximize restore", .settling(hitch: 200)) { try await script.paneMotion("maximize-restore") },
        BenchStep("pane drag to dock", .init(hitch: 200)) { try await script.paneMotion("header-drag") },
        BenchStep("pane focus", .settling(hitch: 200, time: 200)) { try await script.focusPanes() },
        BenchStep("pane picker typing", .init(answers: true), prepare: onePage) {
          try await script.typeInPanePicker()
        },
      ]
    }

    private struct ShapedLimits {
      var open = BenchLimits.settling()
      var scroll = BenchLimits()
      var streaming = BenchLimits()
    }

    private static let shapedLimits = [
      "handoff ticket chat": ShapedLimits(
        open: .settling(hitch: 850, time: 1150), scroll: .init(hitch: 200), streaming: .init(hitch: 350)),
      "design ticket chat": ShapedLimits(
        open: .settling(time: 1150), scroll: .init(hitch: 500), streaming: .init(hitch: 400)),
    ]

    // oxlint-disable-next-line visor/comments -- -VisorBenchShaped is name|title pairs, joined with |
    /// The shaped chats `-VisorBenchShaped` names as `name|title` pairs, each opened, scrolled fast and slow, and
    /// streamed into at its end.
    private static func shaped(_ script: BenchScript) -> [BenchStep] {
      let parts = (UserDefaults.standard.string(forKey: "VisorBenchShaped") ?? "").split(separator: "|").map(
        String.init)

      return stride(from: 0, to: parts.count - 1, by: 2).flatMap { at -> [BenchStep] in
        let (name, title) = (parts[at], parts[at + 1])
        let limits = shapedLimits[name] ?? ShapedLimits()

        return [
          BenchStep("open \(name)", limits.open) { try await script.openTimed(title) },
          BenchStep("scroll \(name)", limits.scroll, prepare: opening(script, title)) {
            try await script.scrollTranscript(for: 3, speed: BenchScript.fast)
          },
          BenchStep("scroll \(name) slow", .init(hitch: 200), prepare: opening(script, title)) {
            try await script.scrollTranscript(for: 3, speed: BenchScript.slow)
          },
          BenchStep("streaming \(name)", limits.streaming) {
            try await script.stream(into: try await script.opened(title))
          },
        ]
      }
    }

    /// Steps in the busy layout, each while its other chat streams the same reply from the same point and its
    /// terminal prints.
    private static func busy(_ script: BenchScript, stream key: String) -> [BenchStep] {
      let live = { (step: @escaping () async throws -> BenchSample) in
        { () async throws -> BenchSample in
          try await script.restartStream(key)

          let pump = try script.liveTerminal()

          defer { pump.stop() }

          let sample = try await step()

          guard script.streaming(key) else { throw BenchFailure("The busy chat's reply ended before the step did.") }

          return sample
        }
      }

      return [
        BenchStep(
          "busy scroll heavy chat", .init(),
          live {
            let list = try script.busyTranscript()

            return await script.scroll(list, for: 3, speed: -BenchScript.fast)
          }),
        BenchStep("busy typing", .init(time: 150, answers: true), live { try await script.typeInBusyComposer() }),
        BenchStep("busy divider drag", .init(hitch: 950), live { try await script.dragDivider() }),
        BenchStep("busy maximize restore", .settling(), live { try await script.maximizeWhileTyping() }),
        BenchStep("busy tab switch", .settling(hitch: 900, time: 400), live { try await script.switchBusyTabs() }),
        BenchStep("busy drag to dock", .init(), live { try await script.paneMotion("header-drag") }),
      ]
    }

    /// Shows `routes`, and lets the place settle.
    static func showing(_ script: BenchScript, _ routes: [Route]) -> () async throws -> Void {
      {
        try await script.show(routes)
        try await script.rest(1.2)
      }
    }

    /// Opens the chat `title` unless it shows.
    static func opening(_ script: BenchScript, _ title: String) -> () async throws -> Void {
      { _ = try await script.opened(title) }
    }

    private static func code(_ script: BenchScript) -> [BenchStep] {
      var opened = 0

      return [
        BenchStep("code open file", .settling(hitch: 200, time: 150)) {
          let files = try await script.codeFiles()

          opened += 1

          return try await script.openFile(files[opened % files.count])
        },
        BenchStep("code tab switch", .settling(hitch: 200, time: 150)) {
          let files = try await script.codeFiles()

          opened += 1

          return try await script.switchFile(to: files[opened % 2])
        },
        BenchStep("code find file") { try await script.findFile() },
      ]
    }
  }
#endif
