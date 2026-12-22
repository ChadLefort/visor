#if DEBUG
  import AppKit
  import VisorKit

  /// A screen the bench visits, with the web page `apps/app/src/build/bench/mac-web.ts` sets it beside.
  struct BenchScreen {
    let name: String
    let show: @MainActor (BenchScript) -> Void
  }

  extension BenchScript {
    static func screens(heavy: String) -> [BenchScreen] {
      let place = { (name: String, routes: [Route]) in BenchScreen(name: name) { $0.app.show(routes) } }
      let chat = { (name: String, title: String) in
        BenchScreen(name: name) { script in
          if let key = script.app.dashboard?.conversations.first(where: { $0.summary == title })?.key {
            script.app.showConversation(key)
          }
        }
      }

      return [
        place("home", []), place("chats", [.chats]),
        BenchScreen(name: "ticket") { $0.app.showConversation("TEST-436") },
        chat("heavy chat", heavy), place("calendar", [.calendar]), place("todos", [.todos]), place("jira", [.jira]),
        place("github", [.github]), place("code", Place.code.path),
      ]
    }

    /// Shows a screen and records until its requests are done and none starts for 0.4 s: the time to its first frame,
    /// to the end of its last request, and how many it made.
    func visit(_ screen: BenchScreen) async throws -> [String: Any] {
      let made = RequestTally.made
      var started = CACurrentMediaTime()
      var drawn: CFTimeInterval?
      var active = started
      var seen = made

      let begin = {
        started = CACurrentMediaTime()
        active = started
        screen.show(self)
      }
      let sample = await frames.sample(act: begin) { elapsed in
        let now = CACurrentMediaTime()

        if drawn == nil, elapsed > 0 { drawn = now }

        if !RequestTally.open(after: made).isEmpty || RequestTally.made != seen {
          active = now
          seen = RequestTally.made
        }

        return now - active < 0.4 && now - started < 10
      }

      guard CACurrentMediaTime() - active >= 0.4 else {
        throw BenchFailure("\(screen.name) kept requesting for 10 s: \(RequestTally.open(after: made)).")
      }

      guard showsFocusedPage() else { throw BenchFailure("\(screen.name) went blank.") }

      let shown = drawn ?? started
      var report = sample.report

      report["contentMs"] = (shown - started) * 1000
      report["dataMs"] = (max(active, shown) - started) * 1000
      report["requests"] = seen - made

      return report
    }

    /// Each screen first, then five times again with another screen between, as going back to it is.
    func visits(heavy: String) async throws -> [String: Any] {
      var visited: [String: Any] = [:]

      for screen in Self.screens(heavy: heavy) {
        let away = screen.name == "home" ? Self.screens(heavy: heavy)[1] : Self.screens(heavy: heavy)[0]

        away.show(self)
        try await rest(0.6)

        let first = try await visit(screen)
        var again: [[String: Any]] = []

        for _ in 0..<5 {
          away.show(self)
          try await rest(0.6)
          again.append(try await visit(screen))
        }

        visited[screen.name] = ["first": first, "again": again]
      }

      return visited
    }
  }
#endif
