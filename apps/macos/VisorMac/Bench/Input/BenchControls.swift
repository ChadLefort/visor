#if DEBUG
  import AppKit

  extension BenchScript {
    func control(_ label: String) async throws -> CGPoint {
      var found: CGPoint?

      do {
        try await frames.until("", within: 10) { [window] in
          found = BenchWindow.element(labelled: label, in: window)

          return found != nil
        }
      } catch {
        throw BenchFailure(
          "The window shows no \(label), but \(BenchWindow.labels(in: window).joined(separator: ", ")).")
      }

      guard let found else { throw BenchFailure("The window shows no \(label).") }

      return found
    }

    func openWindow(_ label: String) async throws -> BenchSample {
      let point = try await control(label)
      let before = Set(NSApp.windows.filter(\.isVisible).map(ObjectIdentifier.init))
      let opened = {
        NSApp.windows.first { $0.isVisible && !before.contains(ObjectIdentifier($0)) && $0.frame.height > 80 }
      }
      let sample: BenchSample

      do {
        sample = try await click(label, [BenchClick(point: point) { opened() != nil }], shown: { true })
      } catch {
        throw BenchFailure(
          "\(error.localizedDescription) DIAG at \(point) hit \(String(describing: window.contentView?.superview?.hitTest(point))) windows \(NSApp.windows.map { "\(Swift.type(of: $0)) \($0.isVisible) \($0.frame)" })"
        )
      }

      guard let shown = opened() else { throw BenchFailure("\(label) closed what it opened.") }

      escape(in: shown)
      try await frames.until("What \(label) opened stayed open.", within: 5) { opened() == nil }

      return sample
    }

    // oxlint-disable-next-line visor/comments -- AppKit runs a menu in a tracking loop of its own, which the display link keeps ticking in
    /// Times a click to the menu it opens, and closes the menu.
    func openMenu(
      _ what: String, at point: CGPoint, by button: NSEvent.EventType = .leftMouseDown
    ) async throws
      -> BenchSample
    {
      let watch = BenchMenuWatch()
      let release: NSEvent.EventType = button == .rightMouseDown ? .rightMouseUp : .leftMouseUp
      let sample = try await frames.timed(
        "\(what) opened no menu.", within: 5, settle: 0.4, until: { watch.menu != nil },
        act: { [pointer] in
          pointer.post(button, at: point)
          pointer.post(release, at: point)
        })

      watch.menu?.cancelTracking()
      try await frames.until("\(what)'s menu stayed open.", within: 5) { watch.menu == nil }

      return sample
    }

    private func escape(in window: NSWindow) {
      for type in [NSEvent.EventType.keyDown, .keyUp] {
        let event = NSEvent.keyEvent(
          with: type, location: .zero, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
          windowNumber: window.windowNumber, context: nil, characters: "\u{1B}", charactersIgnoringModifiers: "\u{1B}",
          isARepeat: false, keyCode: 53)

        if let event { NSApp.sendEvent(event) }
      }
    }
  }

  private final class BenchMenuWatch {
    private(set) var menu: NSMenu?
    private var watching: [any NSObjectProtocol] = []

    init() {
      let watch = { [weak self] (name: Notification.Name, began: Bool) in
        NotificationCenter.default.addObserver(forName: name, object: nil, queue: nil) { note in
          nonisolated(unsafe) let menu = note.object as? NSMenu

          MainActor.assumeIsolated { self?.menu = began ? menu : nil }
        }
      }

      watching = [watch(NSMenu.didBeginTrackingNotification, true), watch(NSMenu.didEndTrackingNotification, false)]
    }

    isolated deinit {
      for each in watching { NotificationCenter.default.removeObserver(each) }
    }
  }
#endif
