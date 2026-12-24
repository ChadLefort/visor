#if DEBUG
  import AppKit
  import VisorKit

  // oxlint-disable-next-line visor/comments -- the sample terminal echoes what it's sent, so it prints with no shell behind it
  /// Prints a build log line into the sample terminal each frame, which echoes what it's sent: a terminal busy with
  /// output and no shell behind it.
  final class BenchTerminalPump {
    private var timer: Timer?
    private var line = 0
    private weak var session: TerminalSession?

    func start(_ session: TerminalSession) {
      self.session = session

      let timer = Timer(timeInterval: 1.0 / 60, repeats: true) { [weak self] _ in
        MainActor.assumeIsolated { self?.printLine() }
      }

      RunLoop.main.add(timer, forMode: .common)
      self.timer = timer
    }

    func stop() {
      timer?.invalidate()
      timer = nil
    }

    private func printLine() {
      line += 1
      session?.send(Array("\u{1B}[32m[\(line)]\u{1B}[0m compiled step \(line % 97) of 97, \(line % 13) files\r\n".utf8))
    }
  }

  /// The busy layout `tooling/ios/mac-bench.ts` opens with `-openPanes`: two chats, the sample terminal and Code in
  /// one tab, with a second tab, and `-VisorBenchStreamKey` the chat that streams beside the one the steps use.
  extension BenchScript {
    private var store: PaneStore { .shared }

    var terminal: TerminalSession? {
      store.shown.panes.lazy.compactMap { pane -> TerminalSession? in
        guard let model = self.store.models[pane], case .terminal(let terminal) = model.showing else { return nil }

        return terminal.session
      }.first
    }

    private var code: CodeSession? {
      store.shown.panes.first { pane in
        if case .page(let place, _) = store.models[pane]?.content { place == Place.code.rawValue } else { false }
      }.map(CodeSession.of)
    }

    /// Whether every pane of the busy tab shows its content: both transcripts, Code's editor and a live terminal.
    var busyShown: Bool {
      store.shown.panes.count >= 4 && BenchWindow.transcripts(in: window).count >= 2 && code?.editor.ready == true
        && terminal?.status == .live
    }

    func liveTerminal() throws -> BenchTerminalPump {
      guard let terminal else { throw BenchFailure("The busy layout has no live terminal.") }

      let pump = BenchTerminalPump()

      pump.start(terminal)

      return pump
    }

    /// Stops any reply in the streaming chat and starts the demo's longest scripted one, which streams at the
    /// demo's steady rate for longer than a step takes, so each sample starts with the same stream half a second in.
    func restartStream(_ key: String, asking: String = "Explain every chamber.") async throws {
      guard let client = app.client else { throw BenchFailure("Not connected to the demo.") }

      try await stopStream(key)
      try await client.sendMessage(asking, to: key)
      try await frames.until("The busy chat's reply didn't start.", within: 15) { self.streaming(key) }
      try await rest(0.5)
    }

    func stopStream(_ key: String) async throws {
      guard streaming(key) else { return }

      try await app.client?.stop(key)
      try await frames.until("The busy chat's reply didn't stop.", within: 15) { !self.streaming(key) }
    }

    func streaming(_ key: String) -> Bool {
      app.conversation(key)?.status == .running
    }

    /// The step's transcript: the focused chat's, the busy tab's largest.
    func busyTranscript() throws -> NSScrollView {
      guard let list = BenchWindow.transcripts(in: window).max(by: { $0.frame.height < $1.frame.height }) else {
        throw BenchFailure("The busy layout shows no transcript.")
      }

      return list
    }

    func typeInBusyComposer() async throws -> BenchSample {
      let field = try composer()
      let sample = try await press(Self.typed.prefix(60))

      field.insertText("", replacementRange: NSRange(location: 0, length: field.string.utf16.count))

      return sample
    }

    func maximizeWhileTyping() async throws -> BenchSample {
      let field = try composer()
      let sample = try await paneMotion("maximize-restore")

      guard window.firstResponder === field else {
        throw BenchFailure("Maximizing took the keys from the message box.")
      }

      return sample
    }

    /// Fills the second tab with Jira beside GitHub once, then switches to it and back.
    func switchBusyTabs() async throws -> BenchSample {
      if store.workspaces.count >= 2, store.workspaces[1].panes.count < 2 {
        store.showTab(2)
        app.show(Place.jira.path)
        store.split(.right)
        app.show(Place.github.path)
        try await rest(1.5)
        store.showTab(1)
        try await rest(1)
      }

      guard store.workspaces.count >= 2 else { throw BenchFailure("The busy layout has no second tab.") }

      return try await switchTabs()
    }
  }
#endif
