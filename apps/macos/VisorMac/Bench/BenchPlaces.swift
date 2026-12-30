#if DEBUG
  import AppKit
  import VisorKit

  extension BenchScript {
    func resizeHomeComposer() async throws -> BenchSample {
      let handle = "Composer height"
      let low = try await control(handle)
      let raised = await drag(along: [low, CGPoint(x: low.x, y: low.y + 260)], for: 1.5, settle: 0.3)
      let high = try await control(handle)

      guard high.y > low.y + 100 else { throw BenchFailure("The message box didn't grow with its handle.") }

      return raised + (await drag(along: [high, low], for: 1.5, settle: 0.3))
    }

    private func paletteField() async throws -> NSTextView {
      app.paletteOpen = true
      try await frames.until("The palette didn't take the keys.") { [window] in window.firstResponder is NSTextView }
      try await rest(0.3)

      guard let field = window.firstResponder as? NSTextView else {
        throw BenchFailure("The palette didn't take the keys.")
      }

      return field
    }

    private func closePalette() async throws {
      app.paletteOpen = false
      try await frames.until("The palette stayed open.") { [app] in !app.paletteOpen }
      try await rest(0.3)
    }

    func openPalette() async throws -> BenchSample {
      let sample = try await frames.timed(
        "The palette didn't take the keys.",
        until: { [app, window] in app.paletteOpen && window.firstResponder is NSTextView },
        act: { self.app.paletteOpen = true })

      try await closePalette()

      return sample
    }

    func switchFromPalette(to place: Place) async throws -> BenchSample {
      let field = try await paletteField()

      field.insertText(place.title, replacementRange: field.selectedRange())
      try await rest(0.4)

      let sample = try await frames.timed(
        "The palette didn't open \(place.title).", settle: 0.6,
        until: { [app] in !app.paletteOpen && app.shownTab == place },
        act: { field.doCommand(by: #selector(NSResponder.insertNewline(_:))) })

      app.show(Place.home.path)
      try await rest(0.5)

      return sample
    }

    func typeInPalette() async throws -> BenchSample {
      let field = try await paletteField()
      let sample = try await press(Self.typed.prefix(60))

      field.insertText("", replacementRange: NSRange(location: 0, length: field.string.utf16.count))
      try await closePalette()

      return sample
    }

    func typeMatchesInPalette() async throws -> BenchSample {
      let field = try await paletteField()
      let sample = try await typeMatches(in: field)

      try await closePalette()

      return sample
    }

    private func typeMatches(in field: NSTextView) async throws -> BenchSample {
      var sample = BenchSample(frames: [], stalls: [])

      for _ in 0..<5 {
        sample = sample + (try await press("the"))
        field.insertText("", replacementRange: NSRange(location: 0, length: field.string.utf16.count))
        await frames.next()
      }

      return sample
    }

    func typeInPanePicker() async throws -> BenchSample {
      let store = PaneStore.shared

      guard let pane = store.open(.right, beside: store.shown.focused) else {
        throw BenchFailure("Visor opened no pane to pick for.")
      }

      try await frames.until("The pane picker didn't take the keys.") { [window] in
        (window.firstResponder as? NSTextView)?.isFieldEditor == true
      }
      try await rest(0.3)

      guard let field = window.firstResponder as? NSTextView else {
        throw BenchFailure("The pane picker didn't take the keys.")
      }

      let sample = try await typeMatches(in: field)

      store.close(pane)
      try await rest(0.5)

      return sample
    }

    func toggleSidebar() async throws -> BenchSample {
      let keyboard = Keyboard.shared
      let hidden = try await frames.timed("", settle: 0.6, act: { keyboard.toggleSidebar() })

      if let mismatch = SidebarLayoutProbe.capture(in: window).sidebarMismatch(expectedShown: false) {
        throw BenchFailure("Sidebar hide settled wrong: \(mismatch)")
      }

      let shown = try await frames.timed("", settle: 0.6, act: { keyboard.toggleSidebar() })

      guard keyboard.sidebarShown else { throw BenchFailure("The sidebar didn't come back.") }

      if let mismatch = SidebarLayoutProbe.capture(in: window).sidebarMismatch(expectedShown: true) {
        throw BenchFailure("Sidebar show settled wrong: \(mismatch)")
      }

      return hidden + shown
    }

    func toggleSidebarInterrupted() async throws -> BenchSample {
      let keyboard = Keyboard.shared

      let bounceOpen = try await frames.timed("", settle: 0.6) {
        keyboard.toggleSidebar()
        Task { @MainActor in
          try? await Task.sleep(for: .milliseconds(80))
          keyboard.toggleSidebar()
        }
      }

      if let mismatch = SidebarLayoutProbe.capture(in: window).sidebarMismatch(expectedShown: true) {
        throw BenchFailure("Sidebar rapid hide-show settled wrong: \(mismatch)")
      }

      let bounceFolded = try await frames.timed("", settle: 0.6) {
        keyboard.toggleSidebar()
        Task { @MainActor in
          try? await Task.sleep(for: .milliseconds(80))
          keyboard.toggleSidebar()
          try? await Task.sleep(for: .milliseconds(80))
          keyboard.toggleSidebar()
        }
      }

      if let mismatch = SidebarLayoutProbe.capture(in: window).sidebarMismatch(expectedShown: false) {
        throw BenchFailure("Sidebar rapid 3x toggle settled wrong: \(mismatch)")
      }

      let switchDuringShow = try await frames.timed("", settle: 0.6) {
        keyboard.toggleSidebar()
        Task { @MainActor in
          try? await Task.sleep(for: .milliseconds(50))
          self.app.show(Place.chats.path)
        }
      }

      if let mismatch = SidebarLayoutProbe.capture(in: window).sidebarMismatch(expectedShown: true) {
        throw BenchFailure("Sidebar show with place switch settled wrong: \(mismatch)")
      }

      return bounceOpen + bounceFolded + switchDuringShow
    }

    func switchTabs() async throws -> BenchSample {
      let store = PaneStore.shared

      if store.workspaces.count < 2 {
        guard store.newTab() != nil else { throw BenchFailure("Visor opened no second tab.") }

        app.show(Place.chats.path)
        try await rest(1)
        store.showTab(1)
        try await rest(0.5)
      }

      let there = try await frames.timed(
        "Tab 2 didn't show.", settle: 0.5, until: { store.shownID == store.workspaces[1].id }, act: { store.showTab(2) }
      )
      let back = try await frames.timed(
        "Tab 1 didn't show.", settle: 0.5, until: { store.shownID == store.workspaces[0].id }, act: { store.showTab(1) }
      )

      return there + back
    }
  }
#endif
