#if DEBUG
  import AppKit

  extension BenchScript {
    func control(_ label: String) async throws -> CGPoint {
      var found: CGPoint?

      try await frames.until("The window shows no \(label).", within: 10) { [window] in
        found = BenchWindow.element(labelled: label, in: window)

        return found != nil
      }

      guard let found else { throw BenchFailure("The window shows no \(label).") }

      return found
    }

    func openWindow(_ label: String) async throws -> BenchSample {
      let before = Set(NSApp.windows.filter(\.isVisible).map(ObjectIdentifier.init))
      let opened = {
        NSApp.windows.first { $0.isVisible && !before.contains(ObjectIdentifier($0)) && $0.frame.height > 80 }
      }
      let sample = try await clickOpen(label) { opened() != nil }

      guard let shown = opened() else { throw BenchFailure("\(label) closed what it opened.") }

      escape(in: shown)
      try await frames.until("What \(label) opened stayed open.", within: 5) { opened() == nil }

      return sample
    }

    func openForm(_ label: String) async throws -> BenchSample {
      let fields = { [window] in BenchWindow.editors(in: window).count }
      let before = fields()
      let sample = try await clickOpen(label) { fields() > before }

      for _ in 0..<3 where fields() > before {
        escape(in: window)
        try await rest(0.5)
      }

      guard fields() == before else {
        throw BenchFailure("The form \(label) opened stayed open.")
      }

      return sample
    }

    private func clickOpen(_ label: String, _ opened: @escaping () -> Bool) async throws -> BenchSample {
      try await click(label, [BenchClick(point: try await control(label), lit: opened)], shown: { true })
    }

    // oxlint-disable-next-line visor/comments -- AppKit runs a menu in a tracking loop of its own, which the display link keeps ticking in
    /// Times a press to the menu it opens, which holds the run loop in its own mode while it's shown, and closes the
    /// menu with Escape.
    func openMenu(
      _ what: String, at point: CGPoint, by press: NSEvent.EventType = .leftMouseDown
    ) async throws -> BenchSample {
      let release: NSEvent.EventType = press == .rightMouseDown ? .rightMouseUp : .leftMouseUp
      let tracking = { RunLoop.main.currentMode == .eventTracking }
      let sample = try await frames.timed(
        "\(what) opened no menu.", within: 5, settle: 0.4, until: tracking,
        act: { [pointer] in
          pointer.post(press, at: point)

          if press == .leftMouseDown { pointer.post(release, at: point) }
        })

      escape(in: window)
      try await frames.until("\(what)'s menu stayed open.", within: 5) { !tracking() }

      if press == .rightMouseDown { pointer.post(release, at: point) }

      return sample
    }

    private func escape(in window: NSWindow) {
      for type in [NSEvent.EventType.keyDown, .keyUp] {
        let event = NSEvent.keyEvent(
          with: type, location: .zero, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
          windowNumber: window.windowNumber, context: nil, characters: "\u{1B}", charactersIgnoringModifiers: "\u{1B}",
          isARepeat: false, keyCode: 53)

        if let event { NSApp.postEvent(event, atStart: false) }
      }
    }
  }
#endif
