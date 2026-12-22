#if DEBUG
  import AppKit
  import VisorKit

  // oxlint-disable-next-line visor/comments -- Chromium draws pages in processes of its own, so the app's frames say little of them
  /// The browser from the outside: how long what a person asks for takes, and the memory of the app and every process
  /// Chromium starts for it.
  extension BenchScript {
    private static let tabs = 5
    private static let cycles = 10
    private var session: BrowserSession { BrowserPlace.shared.model.session }

    func browser(page: URL, blocks: Bool) async throws -> [String: Any] {
      guard CEFRuntime.shared.isBundled else { throw BenchFailure("The bench's app has no Chromium.") }

      guard let client = app.client else { throw BenchFailure("Not connected to the demo.") }

      if ExtensionLibrary.shared.isOn(StoreExtension.ublock) != blocks {
        ExtensionLibrary.shared.turn(StoreExtension.ublock, on: blocks)
      }

      let reach = BrowserReach(client: client, linkedHosts: app.group.hosts)
      let pages = (0...Self.tabs).map { page.appending(queryItems: [URLQueryItem(name: "tab", value: "\($0)")]) }

      let first = try await frames.timed(
        "Chromium didn't start.", within: 60, settle: 0.3,
        until: { self.session.shown?.browserReady == true }, act: { self.app.show(Place.sites.path) }
      ).walls[0]

      _ = try await timed("The first page") { self.session.open(pages[0], reach) { _ in false } }

      var opened: [Double] = []

      for page in pages.dropFirst() { opened.append(try await timed("A tab") { self.session.add(reach, url: page) }) }

      let tabs = session.tabs.map(\.id)
      var switched: [Double] = []

      for id in tabs + tabs { switched.append(try await turn(to: id)) }

      var loads: [Double] = []

      for _ in 0..<Self.tabs { loads.append(try await timed("A reload") { self.session.shown?.reload() }) }

      let open = try await restingMemory()
      let tools = try await frames.timed(
        "The developer tools didn't show.", within: 60, settle: 0.3,
        until: { self.session.shown?.tools?.ready == true }, act: { PaneStore.shared.toggleTools(of: self.session) }
      ).walls[0]
      let withTools = try await restingMemory()

      PaneStore.shared.toggleTools(of: session)
      try await rest(1)

      let divider = try await paneMotion("divider-row").report

      for cycle in 0..<Self.cycles {
        let tab = session.add(reach, url: page)

        do {
          try await frames.until("", within: 30) { tab.browserReady && !tab.loading }
        } catch {
          throw BenchFailure(
            "Tab \(cycle + 1) of \(Self.cycles) didn't load: ready \(tab.browserReady), loading \(tab.loading), \(Int(tab.progress * 100))%."
          )
        }
        session.close(tab.id)
      }

      let cycled = try await restingMemory()

      for id in tabs.dropFirst() { session.close(id) }

      let closed = try await restingMemory()

      return [
        "startMs": first, "openMs": opened, "switchMs": switched, "loadMs": loads, "toolsMs": tools, "divider": divider,
        "openMemory": open, "toolsMemory": withTools, "cycledMemory": cycled, "closedMemory": closed,
      ]
    }

    private func turn(to id: BrowserTab.ID) async throws -> Double {
      let page = session.tabs.first { $0.id == id }?.hosts.page
      let sample = try await frames.timed(
        "A browser tab didn't show.", settle: 0.3,
        until: { page?.window != nil && page?.isHiddenOrHasHiddenAncestor == false },
        act: { self.session.select(id) })

      return sample.walls[0]
    }

    private func timed(_ what: String, act: @escaping () -> Void) async throws -> Double {
      var started = false
      let sample = try await frames.timed(
        "\(what) didn't load.", within: 60, settle: 0.3,
        until: {
          guard let tab = self.session.shown else { return false }

          started = started || tab.loading

          return started && tab.browserReady && !tab.loading
        }, act: act)

      return sample.walls[0]
    }

    private func restingMemory() async throws -> [String: Any] {
      let own = try await restingFootprint()
      let helpers = BenchUsage.helpers

      return ["app": own, "helpers": helpers.reduce(0, +), "processes": helpers.count]
    }
  }
#endif
