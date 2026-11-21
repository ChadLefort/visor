import Observation
import SwiftUI
import TerminalCore
import UIKit
import VisorKit

/// Where a terminal's program runs.
enum TerminalSource: Hashable {
  /// A login shell Visor runs, by its terminal id: a conversation's key, or `home`.
  case shell(String)
  /// A terminal in a Rex session on Visor's machine.
  case rex(session: String, block: String)
  #if DEBUG
    /// Canned output and a local echo, for screenshots of the drawing without a server.
    case sample
  #endif
}

/// One terminal on screen: the emulator, the program it's connected to, and the keyboard row's
/// state. The canvas draws it and sends what's typed through it.
@Observable
final class TerminalSession {
  enum Status: Equatable {
    case connecting, live, reconnecting, ended
    case failed(String)
  }

  /// A modifier on the keyboard row: held for the next key, or locked until it's tapped again.
  enum Sticky: Equatable {
    case off, once, locked

    var on: Bool { self != .off }
  }

  /// A Rex terminal arrives whole in a snapshot, which replaces this one.
  private(set) var terminal: Terminal
  let source: TerminalSource
  private(set) var status: Status = .connecting
  /// Where the shell runs, once the server says.
  private(set) var folder: String?
  private(set) var title = ""
  /// The theme's terminal background, which the screen fills around the grid.
  private(set) var background = TerminalColor(red: 0x28, green: 0x2C, blue: 0x34)
  var control: Sticky = .off
  var alt: Sticky = .off
  var selecting = false
  var editingSnippets = false
  /// The snippets panel over the bottom of the screen, which takes the keyboard's place.
  var panelOpen = false
  /// Whether the keyboard is up, so the bar rides on it or sits at the foot of the screen.
  var keyboardShown = false
  private(set) var listening = false

  /// Redraws the canvas; the canvas sets it.
  @ObservationIgnored var redraw: () -> Void = {}
  @ObservationIgnored var hideKeyboard: () -> Void = {}
  @ObservationIgnored var showKeyboard: () -> Void = {}
  @ObservationIgnored var pressKey: (TerminalKey, TerminalModifiers) -> Void = { _, _ in }
  /// The canvas draws a new terminal from now on.
  @ObservationIgnored var terminalReplaced: (Terminal) -> Void = { _ in }

  @ObservationIgnored private var task: Task<Void, Never>?
  @ObservationIgnored private var input: InputQueue?
  @ObservationIgnored private var size = (columns: 80, rows: 24)
  @ObservationIgnored private var replaying = false
  @ObservationIgnored private var voice: VoiceEngine?
  @ObservationIgnored private var resizing: Task<Void, Never>?
  /// The canvas has said what fits it, so there's a size worth asking Rex for.
  @ObservationIgnored private var measured = false

  @ObservationIgnored private var palette: TerminalPalette?

  /// A Rex terminal's size is Rex's: the phone asks for its own and shows whatever Rex gives it.
  var fixedGrid: Bool {
    if case .rex = source { return true }

    return false
  }

  init(source: TerminalSource) throws {
    terminal = try Terminal(columns: 80, rows: 24)
    self.source = source
    adopt(terminal)
  }

  private func adopt(_ terminal: Terminal) {
    terminal.titleChanged = { [weak self] title in self?.title = title }

    if let palette { terminal.setPalette(palette) }

    // Rex's own terminal answers a program's questions. A Visor shell's get answers here, except
    // while the server replays what the shell printed before, which asked its questions long ago.
    guard !fixedGrid else { return }

    terminal.reply = { [weak self] bytes in
      guard let self, !replaying else { return }

      send(bytes)
    }
  }

  func apply(_ theme: VisorTheme) {
    let palette = TerminalPalette.visor(theme)

    self.palette = palette
    terminal.setPalette(palette)
    background = palette.background
    redraw()
  }

  // MARK: The connection

  func start(_ app: AppModel) {
    guard task == nil else { return }

    switch source {
    case .shell(let id):
      guard let client = app.client else {
        status = .failed("Not connected to Visor.")

        return
      }

      let shell = ShellConnection(client: client, id: id)

      input = InputQueue(send: { try await shell.input($0) })
      task = Task { [weak self] in await self?.follow(shell) }
    case .rex(let session, let block):
      guard let client = app.client else {
        status = .failed("Not connected to Visor.")

        return
      }

      let rex = RexConnection(client: client, session: session, block: block)

      input = InputQueue(send: { try await rex.input($0) })
      task = Task { [weak self] in await self?.follow(rex) }
    #if DEBUG
      case .sample:
        status = .live
        terminal.write(Self.sampleOutput)
        redraw()
    #endif
    }
  }

  func stop() {
    task?.cancel()
    task = nil
    voice?.stop()
  }

  /// Lets go of the stream while the app is away, which gives a Rex pane back to the Mac, and says
  /// so until `reconnect` picks it up again.
  func pause() {
    stop()
    status = .reconnecting
  }

  /// Reopens the stream now, as after the app comes back to the front.
  func reconnect(_ app: AppModel) {
    stop()
    start(app)
  }

  private func follow(_ shell: ShellConnection) async {
    var backoff: Duration = .seconds(1)

    while !Task.isCancelled {
      do {
        folder = try await shell.open(columns: size.columns, rows: size.rows)

        var first = true

        for try await output in shell.output() {
          switch output {
          case .data(let text):
            // Each connection starts with the shell's recent output, so the screen starts over.
            if first {
              replaying = true
              terminal.reset()
              terminal.write(text)
              replaying = false
              first = false
              status = .live
              backoff = .seconds(1)
              // The keyboard may have changed the grid since the shell opened.
              resized(columns: size.columns, rows: size.rows)
              #if DEBUG
                // Screenshots type a command without tapping: `-VisorTerminalInput 'ls\r'`.
                if let typed = UserDefaults.standard.string(forKey: "VisorTerminalInput") {
                  send(Array(typed.replacingOccurrences(of: "\\r", with: "\r").utf8))
                }
              #endif
            } else {
              terminal.write(text)
            }

            redraw()
          case .exit:
            status = .ended

            return
          }
        }
      } catch let error as VisorError where error.status == 400 || error.signedOut {
        status = .failed(error.message)

        return
      } catch {
        if Task.isCancelled { return }
      }

      status = .reconnecting
      try? await Task.sleep(for: backoff)
      backoff = min(backoff * 2, .seconds(30))
    }
  }

  private func follow(_ rex: RexConnection) async {
    var backoff: Duration = .seconds(1)

    while !Task.isCancelled {
      do {
        for try await output in rex.output() {
          switch output {
          case .snapshot(let bytes):
            restore(Array(bytes))
            backoff = .seconds(1)
            // Each stream is a new reader, which takes the pane at the phone's size.
            fit(rex)
          case .data(let bytes): terminal.write(bytes)
          case .resize(let columns, let rows):
            terminal.resize(columns: columns, rows: rows, cellWidth: 8, cellHeight: 16)
          case .exit:
            status = .ended
            redraw()

            return
          }

          redraw()
        }
      } catch let error as VisorError where error.status == 400 || error.signedOut {
        status = .failed(error.message)

        return
      } catch {
        if Task.isCancelled { return }
      }

      status = .reconnecting
      try? await Task.sleep(for: backoff)
      backoff = min(backoff * 2, .seconds(30))
    }
  }

  // Each connection starts with the whole terminal; a snapshot this version can't read leaves the
  // screen as it was and says so.
  private func restore(_ bytes: [UInt8]) {
    guard let restored = try? Terminal.restore(snapshot: bytes) else {
      status = .failed("This version of the app can't read Rex's terminal.")

      return
    }

    terminal = restored.terminal
    adopt(restored.terminal)

    if restored.length < bytes.count { terminal.write(bytes[restored.length...]) }

    terminalReplaced(restored.terminal)
    status = .live
  }

  /// Hangs up the shell.
  func end(_ app: AppModel) {
    guard case .shell(let id) = source, let client = app.client else { return }

    Task { try? await ShellConnection(client: client, id: id).close() }
  }

  // MARK: Typing

  func send(_ bytes: [UInt8]) {
    let text = String(decoding: bytes, as: UTF8.self)

    switch source {
    case .shell, .rex: if let input { Task { await input.type(text) } }
    #if DEBUG
      case .sample:
        terminal.write(text == "\r" ? "\r\n" : text)
        redraw()
    #endif
    }
  }

  /// The grid changed size; the program hears once it settles.
  func resized(columns: Int, rows: Int) {
    size = (columns, rows)
    measured = true

    guard status == .live, let client = AppModel.shared.client else { return }

    switch source {
    case .shell(let id):
      settle { try await ShellConnection(client: client, id: id).resize(columns: columns, rows: rows) }
    case .rex(let session, let block):
      fit(RexConnection(client: client, session: session, block: block))
    #if DEBUG
      case .sample: break
    #endif
    }
  }

  private func fit(_ rex: RexConnection) {
    guard measured else { return }

    let size = size

    settle { try await rex.fit(columns: size.columns, rows: size.rows) }
  }

  // A drag of the keyboard or a pinch changes the size many times; only where it stops is sent.
  private func settle(_ send: @escaping @Sendable () async throws -> Void) {
    resizing?.cancel()
    resizing = Task {
      try? await Task.sleep(for: .milliseconds(150))

      guard !Task.isCancelled else { return }

      try? await send()
    }
  }

  /// The row's held modifiers for one key; a one-shot one lets go.
  func takeModifiers() -> TerminalModifiers {
    var modifiers: TerminalModifiers = []

    if control.on { modifiers.insert(.control) }
    if alt.on { modifiers.insert(.alt) }
    if control == .once { control = .off }
    if alt == .once { alt = .off }

    return modifiers
  }

  func paste() {
    guard let text = UIPasteboard.general.string, !text.isEmpty else { return }

    send(terminal.paste(text))
  }

  /// A key from the bar or the pad, with the bar's held modifiers added.
  func press(_ key: TerminalKey, _ modifiers: TerminalModifiers = []) { pressKey(key, modifiers) }

  func run(_ snippet: TerminalSnippet) {
    guard snippet.keys == nil else {
      for press in snippet.presses {
        switch press {
        case .key(let key, let modifiers): send(terminal.encode(key, modifiers: modifiers))
        case .text(let text): send(Array(text.utf8))
        }
      }

      return
    }

    send(terminal.paste(snippet.text))

    if snippet.enter { send(terminal.encode(.enter)) }
  }

  func copySelection() {
    if let text = terminal.selectedText(), !text.isEmpty { UIPasteboard.general.string = text }

    terminal.clearSelection()
    selecting = false
    redraw()
  }

  /// Dictates into the terminal: what's heard is typed once it's done, without pressing Return.
  func dictate() {
    if let voice {
      finishDictating(voice)

      return
    }

    let voice = VoiceEngine()

    self.voice = voice
    listening = true

    Task {
      do {
        try await voice.start { _ in }
      } catch {
        return finishDictating(voice)
      }

      // A pause after words ends it, as the composer's mic does.
      while self.voice === voice {
        try? await Task.sleep(for: .milliseconds(200))

        if !voice.heard.isEmpty, voice.sinceWords > Dictation.pause { return finishDictating(voice) }
      }
    }
  }

  private func finishDictating(_ voice: VoiceEngine) {
    let heard = voice.take()

    voice.stop()
    self.voice = nil
    listening = false

    if !heard.isEmpty { send(terminal.paste(heard)) }
  }

  #if DEBUG
    static let sampleOutput =
      "\u{1B}[44;30m \u{F07C} ~/visor \u{1B}[45;34m\u{E0B0}\u{1B}[30m \u{E725} ios-app \u{1B}[0;35m\u{E0B0}\u{1B}[0m \u{F00C}\r\n"
      + "\u{1B}[1;32m~/visor\u{1B}[0m on \u{1B}[35mios-terminal\u{1B}[0m\r\n$ ls\r\n"
      + "\u{1B}[1;34mapps\u{1B}[0m  \u{1B}[1;34mdocs\u{1B}[0m  \u{1B}[1;34mpackages\u{1B}[0m  package.json  \u{1B}[33mREADME.md\u{1B}[0m\r\n"
      + "$ git log --oneline -3\r\n"
      + "\u{1B}[33m400f389\u{1B}[0m Plan the iPhone terminal\r\n"
      + "\u{1B}[33m8441c03\u{1B}[0m Copilot usage from an org pool\r\n"
      + "\u{1B}[33m29f0fa0\u{1B}[0m Keep a broken gh apart\r\n"
      + "$ colors\r\n"
      + (1...6).map { "\u{1B}[4\($0)m   \u{1B}[0m" }.joined() + "\r\n"
      + "\u{1B}[1mbold\u{1B}[0m \u{1B}[3mitalic\u{1B}[0m \u{1B}[4munderline\u{1B}[0m \u{1B}[7minverse\u{1B}[0m\r\n$ "
  #endif
}
