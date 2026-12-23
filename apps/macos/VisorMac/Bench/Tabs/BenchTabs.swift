#if DEBUG
  import AppKit
  import VisorKit

  extension BenchSuites {
    static func tabs(_ script: BenchScript) -> [BenchStep] {
      let arranged = { (tabs: Int, panes: Int) in { try await script.arrange(tabs: tabs, panes: panes) } }
      let most = PaneLimits.shared.workspaces

      return [
        BenchStep("open tab", .settling(), prepare: arranged(2, 1)) { try await script.openTab() },
        BenchStep("close tab", .settling(), prepare: arranged(3, 1)) { try await script.closeTab() },
        BenchStep("reorder tabs", prepare: arranged(4, 1)) { try await script.reorderTabs() },
        BenchStep("move pane to another tab", prepare: arranged(2, 2)) { try await script.movePaneToTab() },
        BenchStep("click through \(most) tabs", .settling(), prepare: arranged(most, 1)) {
          try await script.clickThroughTabs()
        },
        BenchStep("back from a chat to chats in a pane", .settling(), prepare: arranged(2, 1)) {
          try await script.backToChats()
        },
      ]
    }
  }

  extension BenchScript {
    private var store: PaneStore { .shared }

    func arrange(tabs: Int, panes: Int) async throws {
      let pages = [Place.chats, .todos, .calendar, .jira]

      for floated in store.floating { store.closeFloating(floated.pane) }

      store.reset()
      app.show(pages[0].path)
      try await rest(0.3)

      for index in 1..<max(panes, 1) {
        guard let pane = store.open(.right, beside: store.shown.focused) else {
          throw BenchFailure("Visor opened no pane \(index + 1).")
        }

        store.fill(pane, with: pages[index % pages.count].path)
      }

      for index in 1..<max(tabs, 1) {
        guard let pane = store.newTab() else { throw BenchFailure("Visor opened no tab \(index + 1).") }

        store.fill(pane, with: pages[index % pages.count].path)
      }

      store.showTab(1)
      try await rest(1)

      var strip: [String: CGRect] = [:]

      try await frames.until("The tab strip never held still.", within: 10) {
        let last = strip

        strip = PaneDrag.shared.tabFrames

        return tabs == 1 || (strip.count == tabs && strip == last)
      }

      guard showsEveryPane() else { throw BenchFailure("A pane set up for the step shows no page.") }

      guard store.workspaces.count == tabs, store.shown.panes.count == panes else {
        throw BenchFailure(
          "Visor has \(store.workspaces.count) tabs and \(store.shown.panes.count) panes, with \(NSStringFromSize(store.bounds.size)) for them."
        )
      }
    }

    func openTab() async throws -> BenchSample {
      let count = store.workspaces.count
      let last = try tab(count - 1)
      let plus = CGPoint(x: last.maxX + 16, y: last.midY)

      return try await click(
        "A new tab", [BenchClick(point: plus) { self.store.workspaces.count > count }], shown: { true })
    }

    // oxlint-disable-next-line visor/comments -- AppKit runs a context menu in a tracking loop of its own, which holds the main thread
    /// Closed as its menu does it, since a tab has no button that closes it.
    func closeTab() async throws -> BenchSample {
      let closing = store.shownID

      return try await frames.timed(
        "The tab didn't close.", until: { !self.store.workspaces.contains { $0.id == closing } },
        act: { self.store.closeTab(closing) })
    }

    func reorderTabs() async throws -> BenchSample {
      let first = store.workspaces[0].id
      let (from, to) = (try tab(0), try tab(store.workspaces.count - 1))
      let sample = await drag(
        along: [CGPoint(x: from.midX, y: from.midY), CGPoint(x: to.maxX - 4, y: to.midY)], for: 0.8)

      guard store.workspaces[0].id != first else { throw BenchFailure("The dragged tab stayed first.") }

      return sample
    }

    // oxlint-disable-next-line visor/comments -- a tab shows itself once a drag has hovered it for PaneTabs.switchHover
    /// Drags a pane over another tab, waits there until Visor shows that tab, and drops the pane at its right edge.
    func movePaneToTab() async throws -> BenchSample {
      let pane = store.shown.panes[1]
      let target = store.workspaces[1].id
      let from = try header(of: pane)
      let first = try tab(1)
      let hovering = { [self] in
        let over = (try? tab(1)) ?? first

        return CGPoint(x: over.midX, y: over.midY)
      }
      let edge = CGPoint(x: store.area.maxX - 60, y: (window.contentView?.bounds.height ?? 0) - store.area.midY)
      let sample = await drag(along: [from, hovering(), hovering(), edge], for: 2.7)

      guard store.workspaces.first(where: { $0.id == target })?.panes.contains(pane) == true else {
        throw BenchFailure("The pane didn't move to the tab.")
      }

      return sample
    }

    func clickThroughTabs() async throws -> BenchSample {
      var sample = BenchSample(frames: [], stalls: [])

      for (index, workspace) in store.workspaces.enumerated().dropFirst() {
        let frame = try tab(index)

        sample =
          sample
          + (try await click(
            "Tab \(index + 1)",
            [BenchClick(point: CGPoint(x: frame.midX, y: frame.midY)) { self.store.shownID == workspace.id }],
            shown: showsEveryPane))
      }

      return sample
    }

    /// Opens three chats over the Chats list in a pane, and times the click on the rail that goes back to the list.
    func backToChats() async throws -> BenchSample {
      guard let rail = try railPoints().first(where: { $0.place == .chats }) else {
        throw BenchFailure("The rail has no Chats.")
      }

      let listed = { self.store.sidebar.place == .chats && self.store.sidebar.path.isEmpty }
      var sample = BenchSample(frames: [], stalls: [])

      for chat in listedChats.prefix(3) {
        let arriving = arrivingTranscript()

        _ = try await frames.timed(
          "\(chat.title) didn't open in the pane.", until: { arriving() && self.showsFocusedPage() },
          act: { self.app.show(self.app.routes(toConversation: chat.id, from: .chats)) })

        sample =
          sample
          + (try await click(
            "Chats after \(chat.title)", [BenchClick(point: rail.point, lit: listed)],
            shown: { listed() && self.showsFocusedPage() }))
      }

      return sample
    }

    private func tab(_ index: Int) throws -> CGRect {
      guard let frame = PaneDrag.shared.tabFrames[store.workspaces[index].id], let content = window.contentView else {
        throw BenchFailure("The tab strip shows no tab \(index + 1).")
      }

      return CGRect(
        x: frame.minX, y: content.bounds.height - frame.maxY, width: frame.width, height: frame.height)
    }
  }
#endif
