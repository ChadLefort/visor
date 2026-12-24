#if DEBUG
  import AppKit
  import VisorKit

  private struct BenchTarget {
    let name: String
    let point: () async throws -> CGPoint
    let lit: () -> Bool
    var arriving: () -> () -> Bool = { { true } }
    var countsFirst = true
  }

  extension BenchScript {
    private static let rounds = 4
    private static let returns = 10
    private static let quickly = 0.12

    func navigation(stream: String?) async throws -> (clicks: [String: Any], failures: [String: String], memory: Double)
    {
      let pump = try stream.map { _ in try liveTerminal() }
      var measured: [String: (first: [String: Any]?, again: [[String: Any]])] = [:]
      var failures: [String: String] = [:]

      defer { pump?.stop() }

      func take(_ name: String, _ targets: [BenchTarget], round: Int) async {
        guard failures[name] == nil, let last = targets.last else { return }

        do {
          if let stream, !streaming(stream) { try await restartStream(stream) }

          var clicks: [BenchClick] = []

          for index in targets.indices {
            let point = try await targets[index].point()

            clicks.append(BenchClick(point: point) { targets[index...].contains { $0.lit() } })
          }

          try await rest(0.4)

          let sample = try await click(
            name, clicks, every: Self.quickly, settles: stream == nil, shown: last.arriving()
          ).report

          guard window.toolbar?.items.contains(where: { $0.label == "New pane" }) == true else {
            throw BenchFailure("\(name) left the toolbar without the window's own buttons.")
          }

          if round > 0 {
            measured[name, default: (nil, [])].again.append(sample)
          } else if last.countsFirst {
            measured[name, default: (nil, [])].first = sample
          }
        } catch {
          failures[name] = error.localizedDescription
        }
      }

      for (group, start, find) in [("places", [Route](), places), ("chats", Place.work.path, chats)] {
        app.show(start)
        try await rest(1.5)

        let targets = try await find()

        for round in 0..<Self.rounds {
          for target in targets { await take(target.name, [target], round: round) }
        }

        guard stream == nil || group == "places" else { continue }

        let five = Array(targets.prefix(5))

        for round in 1..<Self.rounds {
          app.show(start)
          try await rest(0.6)
          await take("five \(group) quickly", five, round: round)
        }

        guard group == "chats", targets.count >= 2 else { continue }

        for round in 0..<Self.returns {
          await take("back to the last chat", [targets[round % 2]], round: max(round - 1, 0))
        }
      }

      try await rest(2)

      let memory = BenchUsage.footprint

      let clicks = measured.mapValues { visits in
        visits.first.map { ["first": $0, "again": visits.again] } ?? ["again": visits.again]
      }

      return (clicks, failures, memory)
    }

    private func places() async throws -> [BenchTarget] {
      let tiles = try railPoints().filter { $0.place != .sites }

      return (tiles.filter { $0.place != .home } + tiles.filter { $0.place == .home }).map { place, point in
        BenchTarget(
          name: place.rawValue, point: { point },
          lit: { (SidebarGoing.shared.place ?? PaneStore.shared.sidebar.place) == place },
          arriving: { { PaneStore.shared.sidebar.place == place } }, countsFirst: place != .home)
      }
    }

    private func chats() async throws -> [BenchTarget] {
      try await seeFinishedChats()

      return try await clickedChats().map { chat in
        BenchTarget(
          name: "chat \(chat.title)", point: { try await self.chatPoint(chat.id) },
          lit: { (SidebarGoing.shared.page ?? PaneStore.shared.sidebar.path.last) == .conversation(chat.id) },
          arriving: { self.arrivingTranscript() })
      }
    }

    // oxlint-disable-next-line visor/comments -- the app gives a transcript's row views to the next chat's rows
    /// Whether another chat's rows show: most of them lie elsewhere in the document than the rows showing now.
    func arrivingTranscript() -> () -> Bool {
      let before = transcriptRows()

      return {
        let now = self.transcriptRows()

        return now.intersection(before).count * 2 < now.count
      }
    }

    private func transcriptRows() -> Set<[CGFloat]> {
      let store = PaneStore.shared
      let pane = store.chrome ? store.canvas?.screenFrame(of: store.shown.focused).map(window.convertFromScreen) : nil

      return Set(
        BenchWindow.transcripts(in: window, short: true)
          .filter { list in
            let frame = list.convert(list.bounds, to: nil)

            return pane?.contains(CGPoint(x: frame.midX, y: frame.midY)) ?? true
          }
          .flatMap { $0.documentView?.subviews ?? [] }.filter { !$0.isHidden }
          .map { row in
            let frame = row.convert(row.bounds, to: nil)

            return [frame.minY, frame.height]
          })
    }
  }
#endif
