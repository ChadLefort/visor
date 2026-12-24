#if DEBUG
  import AppKit
  import VisorKit

  // oxlint-disable-next-line visor/comments -- the bench passes Chromium its fake devices, so macOS never asks
  /// What pages that ask for the microphone and camera are told and what the person is asked, on pages the bench
  /// serves and with Chromium's made-up devices.
  extension BenchScript {
    private var session: BrowserSession { BrowserPlace.shared.model.session }

    func browserMedia(page: URL) async throws -> [String: Any] {
      guard CEFRuntime.shared.isBundled else { throw BenchFailure("The bench's app has no Chromium.") }

      guard MacDevices.areFake else { throw BenchFailure("The bench would use this Mac's own devices.") }

      guard let client = app.client, let host = page.host(), let port = page.port,
        let framed = PageOrigin("http://localhost:\(port)/"), let site = PageOrigin(page.absoluteString)
      else { throw BenchFailure("The bench has no demo or no page.") }

      let reach = BrowserReach(client: client, linkedHosts: app.group.hosts)

      app.show(Place.sites.path)
      try await frames.until("Chromium didn't start.", within: 60) { self.session.shown?.browserReady == true }

      let open = { (asks: String) in
        self.session.add(reach, url: URL(string: "/media?\(asks)", relativeTo: page)?.absoluteURL)
      }
      var steps: [String: String] = [:]
      let tab = open("microphone")

      steps["asked"] = try await asks(tab)
      _ = try await run("history.pushState(0, '', '#here')", in: tab)
      try expect(tab.media.question != nil, "A page that only changed its own address lost its question.")

      try await rest(1)
      BrowserFocus.landOnBar(in: window)
      try escape()
      steps["not now"] = try await told(tab, after: "not now")
      steps["asked again on the same page"] = try await run("ask().then(() => document.title)", in: tab)
      try expect(tab.media.question == nil, "The page could ask again after a not now.")

      try await revisit(tab)
      _ = try await asks(tab)
      tab.changeMedia(of: site) { $0.remember(true, [.microphone], for: site) }
      steps["allowed"] = try await told(tab, after: "allowed")
      try await uses(tab, [.microphone])
      _ = try await run("stop()", in: tab)
      try await uses(tab, [])

      try await revisit(tab)
      try await uses(tab, [.microphone])
      steps["next visit"] = try await told(tab, after: "next visit")
      try expect(tab.media.question == nil, "An allowed site was asked about again.")

      let inside = open("microphone&frame")

      steps["frame asked"] = try await asks(inside)
      inside.changeMedia(of: framed) { $0.remember(true, [.microphone], for: framed) }
      steps["frame allowed"] = try await told(inside, after: "frame allowed")
      try await uses(inside, [.microphone])
      inside.changeMedia(of: framed) { $0.forget(framed) }
      steps["frame taken back"] = try await asks(inside)
      inside.open(page)
      try await frames.until("A page that navigated kept its question.") { inside.media.question == nil }

      let both = open("microphone&camera")

      steps["rest asked"] = try await asks(both)
      both.changeMedia(of: site) { $0.remember(false, [.camera], for: site) }
      steps["denied"] = try await told(both, after: "denied")
      both.changeMedia(of: site) { $0.remember(true, [.camera], for: site) }
      try await revisit(both)
      steps["both allowed"] = try await told(both, after: "both allowed")
      try await uses(both, [.camera, .microphone])

      MacDevices.fakeRefusals = [.microphone]
      try await revisit(both)
      try await frames.until("Nothing said that macOS refuses.") { both.media.blocked?.devices == [.microphone] }
      steps["macOS refuses"] = try await told(both, after: "macOS refuses")

      return steps.mapValues {
        $0.replacing("\(host):\(port)", with: "site").replacing("localhost:\(port)", with: "frame")
      }
    }

    private func asks(_ tab: BrowserTab) async throws -> String {
      try await frames.until("No question showed.") { tab.media.question != nil && tab.title == "asking" }
      try await rest(0.3)

      return tab.media.question?.line ?? "nothing"
    }

    private func revisit(_ tab: BrowserTab) async throws {
      try await run("document.title = 'leaving'", in: tab)
      try await frames.until("The page didn't take a new title.") { tab.title == "leaving" }
      tab.reload()
    }

    private func told(_ tab: BrowserTab, after step: String) async throws -> String {
      do {
        try await frames.until("") { tab.title.map { $0.hasPrefix("got") || $0.hasSuffix("Error") } == true }
      } catch {
        throw BenchFailure(
          "After \(step) the page got no answer: it says \(tab.title ?? "nothing") and \(tab.media.question?.line ?? "asks nothing")."
        )
      }

      return tab.title ?? "nothing"
    }

    private func uses(_ tab: BrowserTab, _ devices: Set<PageDevice>) async throws {
      try await frames.until("The tab didn't show that it uses \(devices.map(\.name)).") { tab.media.using == devices }
    }

    @discardableResult private func run(_ script: String, in tab: BrowserTab) async throws -> String {
      let reply = try await tab.ensureDevTools().send(
        "Runtime.evaluate", params: ["expression": script, "awaitPromise": true, "returnByValue": true])

      return (reply["result"] as? [String: Any])?["value"] as? String ?? "nothing"
    }

    private func escape() throws {
      let press = NSEvent.keyEvent(
        with: .keyDown, location: .zero, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
        windowNumber: window.windowNumber, context: nil, characters: "\u{1b}", charactersIgnoringModifiers: "\u{1b}",
        isARepeat: false, keyCode: 53)

      try expect(press.flatMap(VimControls.shared.answer) == true, "Escape didn't reach the question.")
    }

    private func expect(_ met: Bool, _ problem: String) throws {
      if !met { throw BenchFailure(problem) }
    }
  }
#endif
