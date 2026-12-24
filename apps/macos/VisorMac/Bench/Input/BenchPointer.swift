#if DEBUG
  import AppKit

  // oxlint-disable-next-line visor/comments -- AppKit runs a List row's click in a tracking loop that reads queued events
  /// Clicks, drags and wheel turns made of the events a mouse sends. Both halves of a click are queued before either
  /// runs, as a row's tracking loop waits for the release inside the press.
  struct BenchPointer {
    let window: NSWindow

    // oxlint-disable-next-line visor/comments -- NSApplication.postEvent may be called from any thread
    /// Clicks each point in turn, `seconds` apart. The later ones are queued from another thread, so they come on time
    /// while the main thread is still busy with the first, as a person's would.
    func click(_ points: [CGPoint], every seconds: Double = 0) {
      for (index, point) in points.enumerated() {
        let after = seconds * Double(index)

        nonisolated(unsafe) let halves = [
          event(.leftMouseDown, at: point, after: after), event(.leftMouseUp, at: point, after: after + 0.05),
        ].compactMap(\.self)
        let app = NSApplication.shared
        // oxlint-disable-next-line visor/comments -- AppKit declares postEvent for the main actor only, though its reference allows any thread
        // Through its selector, as Swift keeps the method itself on the main actor; a missing argument reads as false.
        let queue = { @Sendable in
          for half in halves { _ = app.perform(NSSelectorFromString("postEvent:atStart:"), with: half, with: nil) }
        }

        if index == 0 {
          queue()
        } else {
          DispatchQueue.global(qos: .userInteractive).asyncAfter(deadline: .now() + after, execute: queue)
        }
      }
    }

    func post(_ type: NSEvent.EventType, at point: CGPoint) {
      if let event = event(type, at: point) { NSApp.postEvent(event, atStart: false) }
    }

    static func turn(_ points: Double, over view: NSView) {
      guard
        let wheel = CGEvent(
          scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 1, wheel1: Int32(-points), wheel2: 0, wheel3: 0),
        let event = NSEvent(cgEvent: wheel)
      else { return }

      view.scrollWheel(with: event)
    }

    private func event(_ type: NSEvent.EventType, at point: CGPoint, after seconds: Double = 0) -> NSEvent? {
      NSEvent.mouseEvent(
        with: type, location: point, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime + seconds,
        windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: 1,
        pressure: type == .leftMouseUp ? 0 : 1)
    }
  }

  extension BenchScript {
    var pointer: BenchPointer { BenchPointer(window: window) }

    func drag(
      along route: @escaping @autoclosure () -> [CGPoint], for seconds: Double, settle: Double = 0.6
    ) async -> BenchSample {
      let points = route()
      var held = true

      let press = { [pointer] in pointer.post(.leftMouseDown, at: points[0]) }

      return await frames.sample(act: press) { [pointer] elapsed in
        let part = min(elapsed / seconds, 1)

        if held {
          let points = route()

          pointer.post(.leftMouseDragged, at: Self.along(points, part))
          held = part < 1

          if !held { pointer.post(.leftMouseUp, at: points[points.count - 1]) }
        }

        return elapsed < seconds + settle
      }
    }

    static func along(_ points: [CGPoint], _ part: Double) -> CGPoint {
      let at = part * Double(points.count - 1)
      let index = min(Int(at), points.count - 2)
      let (from, to, rest) = (points[index], points[index + 1], at - Double(index))

      return CGPoint(x: from.x + (to.x - from.x) * rest, y: from.y + (to.y - from.y) * rest)
    }

    func wheel(
      _ list: NSScrollView, for seconds: Double, speed: Double, back: Bool = true,
      each: @escaping (Double, CGPoint) -> Void = { _, _ in }
    ) async throws -> BenchSample {
      let shown = list.convert(list.visibleRect, to: nil)

      let middle = CGPoint(x: shown.midX, y: shown.midY)
      let over = window.contentView?.superview?.hitTest(middle)

      guard over?.isDescendant(of: list) == true else {
        throw BenchFailure("Something covers \(BenchWindow.describe(list)).")
      }

      let clip = list.contentView
      var (before, owed) = (0.0, 0.0)
      var last = clip.bounds.minY
      var travelled: CGFloat = 0

      let sample = await frames.sample { elapsed in
        owed += (elapsed - before) * (before < seconds ? speed : -speed)
        before = elapsed

        let whole = owed.rounded(.towardZero)

        owed -= whole

        if whole != 0 { BenchPointer.turn(whole, over: list) }

        each(elapsed, middle)

        travelled += abs(clip.bounds.minY - last)
        last = clip.bounds.minY

        return elapsed < (back ? 2 * seconds : seconds)
      }

      guard travelled >= abs(speed) * seconds * (back ? 2 : 1) * 0.8 else {
        throw BenchFailure("The wheel moved \(BenchWindow.describe(list)) only \(Int(travelled)) pt.")
      }

      return sample
    }
  }
#endif
