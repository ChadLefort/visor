#if DEBUG
  import AppKit
  import VisorKit

  extension BenchSuites {
    // oxlint-disable-next-line visor/comments -- the demo's --long-lists gives this server its containers and sensors
    /// The page of the demo's busiest server, scrolled with the wheel to its end and back.
    static func servers(_ script: BenchScript) -> [BenchStep] {
      let page = showing(script, Place.servers.path + [.server(BenchScript.busyServer, "atlas")])

      return [
        BenchStep("scroll server", prepare: page) { try await script.scrollServer() },
        BenchStep("scroll server while values arrive", prepare: page) {
          try await script.scrollServerWhileValuesArrive()
        },
        BenchStep("scroll server under the pointer", prepare: page) {
          try await script.scrollServerUnderPointer()
        },
        BenchStep("walk containers", prepare: page) { try await script.walkContainers() },
      ]
    }
  }

  extension BenchScript {
    fileprivate static let busyServer = "at1as0000000002"
    private static let arrivals = 0.5

    func scrollServer(each: @escaping (Double) -> Void = { _ in }) async throws -> BenchSample {
      let list = try await settledList { [window] in BenchWindow.pageList(in: window) }

      list.contentView.scroll(to: CGPoint(x: list.contentView.bounds.minX, y: 0))
      list.reflectScrolledClipView(list.contentView)
      try await rest(0.3)

      return try await wheel(list, for: BenchWindow.room(list) / Self.fast, speed: Self.fast, each: each)
    }

    func scrollServerUnderPointer() async throws -> BenchSample {
      let list = try await settledList { [window] in BenchWindow.pageList(in: window) }
      let shown = list.convert(list.visibleRect, to: nil)
      let rest = CGPoint(x: shown.minX + shown.width / 4, y: shown.midY)

      return try await scrollServer { [pointer] _ in pointer.post(.mouseMoved, at: rest) }
    }

    func walkContainers() async throws -> BenchSample {
      let list = try await settledList { [window] in BenchWindow.pageList(in: window) }

      list.contentView.scroll(to: CGPoint(x: list.contentView.bounds.minX, y: BenchWindow.room(list)))
      list.reflectScrolledClipView(list.contentView)
      try await rest(0.3)

      guard let rows = BenchWindow.pageRows(in: window) else { throw BenchFailure("No containers to walk.") }

      rows.selectRowIndexes([0], byExtendingSelection: false)
      rows.scrollRowToVisible(0)
      window.makeFirstResponder(rows)
      try await rest(0.3)

      let last = rows.numberOfRows - 1
      var frame = 0
      let sample = await frames.sample { [window] elapsed in
        frame += 1

        if frame.isMultiple(of: 2) { Self.arrowDown(in: window) }

        return rows.selectedRow < last && elapsed < 10
      }

      guard rows.selectedRow == last, rows.visibleRect.contains(rows.rect(ofRow: last)) else {
        throw BenchFailure("The arrow keys stopped at container \(rows.selectedRow + 1) of \(last + 1).")
      }

      return sample
    }

    private static func arrowDown(in window: NSWindow) {
      let arrow = String(UnicodeScalar(UInt16(NSDownArrowFunctionKey)).map(Character.init) ?? " ")
      let event = NSEvent.keyEvent(
        with: .keyDown, location: .zero, modifierFlags: [.function, .numericPad],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil,
        characters: arrow, charactersIgnoringModifiers: arrow, isARepeat: true, keyCode: 125)

      if let event { NSApp.sendEvent(event) }
    }

    /// Two answers take turns on the page, twice a second, as a fresh one does each minute.
    func scrollServerWhileValuesArrive() async throws -> BenchSample {
      let shown = ServersService.server(Self.busyServer, range: "1h")
      var answers: [ServerDetail] = []

      for range in ["12h", "1h"] {
        answers.append(try await app.queries.fetch(ServersService.server(Self.busyServer, range: range)))
      }

      var arrived = 0

      return try await scrollServer { [app] elapsed in
        guard elapsed >= Double(arrived + 1) * Self.arrivals else { return }

        app.queries.set(shown, answers[arrived % answers.count])
        arrived += 1
      }
    }
  }
#endif
