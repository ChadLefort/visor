#if DEBUG
  import AppKit
  import VisorKit

  private struct BenchTarget {
    let name: String
    let click: BenchClick
    var arriving: () -> () -> Bool = { { true } }
    var countsFirst = true
  }

  extension BenchScript {
    private static let rounds = 4
    private static let quickly = 0.12

    func navigation(stream: String?) async throws -> (clicks: [String: Any], failures: [String: String]) {
      let pump = try stream.map { _ in try liveTerminal() }
      var measured: [String: (first: [String: Any]?, again: [[String: Any]])] = [:]
      var failures: [String: String] = [:]

      defer { pump?.stop() }

      func take(_ name: String, _ clicks: [BenchClick], round: Int, _ target: BenchTarget) async {
        guard failures[name] == nil else { return }

        do {
          if let stream, !streaming(stream) { try await restartStream(stream) }

          try await rest(0.4)

          let sample = try await click(
            name, clicks, every: Self.quickly, settles: stream == nil, shown: target.arriving()
          ).report

          if round > 0 {
            measured[name, default: (nil, [])].again.append(sample)
          } else if target.countsFirst {
            measured[name, default: (nil, [])].first = sample
          }
        } catch {
          failures[name] = error.localizedDescription
        }
      }

      for (group, start, find) in [("places", [Route](), places), ("chats", Place.chats.path, chats)] {
        app.show(start)
        try await rest(1.5)

        let targets = try await find()

        for round in 0..<Self.rounds {
          for target in targets { await take(target.name, [target.click], round: round, target) }
        }

        let five = Array(targets.prefix(5))
        let clicks = five.indices.map { index in
          BenchClick(point: five[index].click.point) { five[index...].contains { $0.click.lit() } }
        }

        for round in 1..<Self.rounds {
          app.show(start)
          try await rest(0.6)
          await take("five \(group) quickly", clicks, round: round, five[five.count - 1])
        }
      }

      let clicks = measured.mapValues { visits in
        visits.first.map { ["first": $0, "again": visits.again] } ?? ["again": visits.again]
      }

      return (clicks, failures)
    }

    private func places() async throws -> [BenchTarget] {
      let tiles = try railPoints().filter { $0.place != .sites }

      return (tiles.filter { $0.place != .home } + tiles.filter { $0.place == .home }).map { place, point in
        BenchTarget(
          name: place.rawValue,
          click: BenchClick(point: point) { PaneStore.shared.sidebar.place == place }, countsFirst: place != .home)
      }
    }

    private func chats() async throws -> [BenchTarget] {
      try await chatPoints().map { chat, point in
        BenchTarget(
          name: "chat \(chat.title)",
          click: BenchClick(point: point) { PaneStore.shared.sidebar.path.last == .conversation(chat.id) },
          arriving: { self.arrivingTranscript() })
      }
    }

    func arrivingTranscript() -> () -> Bool {
      let before = transcriptRows()

      return {
        let now = self.transcriptRows()

        return !now.isEmpty && now.isDisjoint(with: before)
      }
    }

    private func transcriptRows() -> Set<ObjectIdentifier> {
      let store = PaneStore.shared
      let pane = store.chrome ? store.canvas?.screenFrame(of: store.shown.focused).map(window.convertFromScreen) : nil

      return Set(
        BenchWindow.transcripts(in: window, short: true)
          .filter { list in
            let frame = list.convert(list.bounds, to: nil)

            return pane?.contains(CGPoint(x: frame.midX, y: frame.midY)) ?? true
          }
          .flatMap { $0.documentView?.subviews ?? [] }.map(ObjectIdentifier.init))
    }
  }
#endif
