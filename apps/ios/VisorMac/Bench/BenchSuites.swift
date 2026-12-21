#if DEBUG
  import Foundation
  import VisorKit

  /// A step the bench repeats, under the name its readings take in `apps/app/src/build/bench/mac-metrics.ts`:
  /// `prepare` sets the window up, and `run` measures.
  struct BenchStep {
    let name: String
    var prepare: () async throws -> Void = {}
    let run: () async throws -> BenchSample

    init(
      _ name: String, prepare: @escaping () async throws -> Void = {}, _ run: @escaping () async throws -> BenchSample
    ) {
      self.name = name
      self.prepare = prepare
      self.run = run
    }
  }

  /// The bench's one catalog of steps, by suite: `MacBench` runs a suite's steps in one process, in order, and
  /// `HitchSurvey` runs every suite the launch arguments allow.
  enum BenchSuites {
    static let all = ["frames", "shaped", "places", "lists", "panes", "code", "busy"]

    private static let rail: [Place] = [.work, .chats, .todos, .calendar, .code, .jira, .github, .servers, .usage]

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
      case "panes": panes(script)
      case "code": code(script)
      default: nil
      }
    }

    private static func chat(_ script: BenchScript, long: String, heavy: String) -> [BenchStep] {
      let scrolls = [("long", long), ("heavy", heavy)].flatMap { name, title in
        [("", BenchScript.fast), (" slow", BenchScript.slow)].map { pace, speed in
          BenchStep("scroll \(name) chat\(pace)", prepare: opening(script, title)) {
            try await script.scrollTranscript(for: 3, speed: speed)
          }
        }
      }
      let inHeavy = opening(script, heavy)

      return [
        BenchStep("open conversation") { try await script.openTimed(heavy) },
        BenchStep("back to chat") { try await script.backToChat(heavy) },
      ] + scrolls + [
        BenchStep("vim line keys", prepare: inHeavy) { try await script.holdLineKeys() },
        BenchStep("vim page keys", prepare: inHeavy) { try await script.holdPageKeys() },
        BenchStep("drawer toggle", prepare: inHeavy) { try await script.toggleDrawer(on: .details) },
        BenchStep("history drawer toggle", prepare: inHeavy) { try await script.toggleDrawer(on: .history) },
        BenchStep("open commit") { try await script.openCommit() },
        BenchStep("drawer drag", prepare: opening(script, long)) { try await script.dragDrawer() },
        BenchStep("chat sidebar toggle", prepare: inHeavy) { try await script.toggleSidebar() },
        BenchStep("chat window resize", prepare: inHeavy) { await script.resize() },
        BenchStep("streaming") { try await script.stream(into: try await script.opened(long)) },
        BenchStep("typing") { try await script.type(into: try await script.opened(long)) },
      ]
    }

    private static func places(_ script: BenchScript) -> [BenchStep] {
      rail.map { place in BenchStep("rail \(place.rawValue)") { try await script.rail(to: place) } } + [
        BenchStep("palette open") { try await script.openPalette() },
        BenchStep("palette switch") { try await script.switchFromPalette(to: .todos) },
        BenchStep("palette typing") { try await script.typeInPalette() },
        BenchStep("sidebar toggle", prepare: showing(script, Place.chats.path)) { try await script.toggleSidebar() },
        BenchStep("sidebar toggle interrupted", prepare: showing(script, Place.calendar.path)) {
          try await script.toggleSidebarInterrupted()
        },
        BenchStep("home sidebar toggle", prepare: showing(script, [])) { try await script.toggleSidebar() },
        BenchStep("tab switch") { try await script.switchTabs() },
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
        }
      ]
    }

    // oxlint-disable-next-line visor/comments -- -VisorBenchTicket names another ticket for a survey against a real backend
    /// The large demo ticket, or the one `-VisorBenchTicket` names.
    private static var ticket: String { UserDefaults.standard.string(forKey: "VisorBenchTicket") ?? "LAB-460" }

    private static func panes(_ script: BenchScript) -> [BenchStep] {
      [
        BenchStep("pane divider drag") { try await script.paneMotion("divider-row") },
        BenchStep("maximize restore") { try await script.paneMotion("maximize-restore") },
        BenchStep("pane drag to dock") { try await script.paneMotion("header-drag") },
        BenchStep("pane focus") { try await script.focusPanes() },
      ]
    }

    // oxlint-disable-next-line visor/comments -- -VisorBenchShaped is name|title pairs, joined with |
    /// The shaped chats `-VisorBenchShaped` names as `name|title` pairs, each opened, scrolled fast and slow, and
    /// streamed into at its end.
    private static func shaped(_ script: BenchScript) -> [BenchStep] {
      let parts = (UserDefaults.standard.string(forKey: "VisorBenchShaped") ?? "").split(separator: "|").map(
        String.init)

      return stride(from: 0, to: parts.count - 1, by: 2).flatMap { at -> [BenchStep] in
        let (name, title) = (parts[at], parts[at + 1])

        return [
          BenchStep("open \(name)") { try await script.openTimed(title) },
          BenchStep("scroll \(name)", prepare: opening(script, title)) {
            try await script.scrollTranscript(for: 3, speed: BenchScript.fast)
          },
          BenchStep("scroll \(name) slow", prepare: opening(script, title)) {
            try await script.scrollTranscript(for: 3, speed: BenchScript.slow)
          },
          BenchStep("streaming \(name)") { try await script.stream(into: try await script.opened(title)) },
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
          "busy scroll heavy chat",
          live {
            let list = try script.busyTranscript()

            return await script.scroll(list, for: 3, speed: -BenchScript.fast)
          }),
        BenchStep("busy typing", live { try await script.typeInBusyComposer() }),
        BenchStep("busy divider drag", live { try await script.paneMotion("divider-row") }),
        BenchStep("busy maximize restore", live { try await script.paneMotion("maximize-restore") }),
        BenchStep("busy tab switch", live { try await script.switchBusyTabs() }),
        BenchStep("busy drag to dock", live { try await script.paneMotion("header-drag") }),
      ]
    }

    /// Shows `routes`, and lets the place settle.
    private static func showing(_ script: BenchScript, _ routes: [Route]) -> () async throws -> Void {
      {
        try await script.show(routes)
        try await script.rest(1.2)
      }
    }

    /// Opens the chat `title` unless it shows.
    private static func opening(_ script: BenchScript, _ title: String) -> () async throws -> Void {
      { _ = try await script.opened(title) }
    }

    private static func code(_ script: BenchScript) -> [BenchStep] {
      var opened = 0

      return [
        BenchStep("code open file") {
          let files = try await script.codeFiles()

          opened += 1

          return try await script.openFile(files[opened % files.count])
        },
        BenchStep("code tab switch") {
          let files = try await script.codeFiles()

          opened += 1

          return try await script.switchFile(to: files[opened % 2])
        },
        BenchStep("code find file") { try await script.findFile() },
      ]
    }
  }
#endif
