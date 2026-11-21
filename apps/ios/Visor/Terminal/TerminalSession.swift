import Observation
import SwiftUI
import TerminalCore
import UIKit
import VisorKit

/// One terminal on screen: the emulator, kept connected through its transport, and the keyboard
/// row's state. The canvas draws it and sends what's typed through it.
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
  let transport: any TerminalTransport
  private(set) var status: Status = .connecting
  /// Where the shell runs, once the server says.
  private(set) var folder: String?
  private(set) var title = ""
  private(set) var palette: TerminalPalette
  /// Something that went wrong while the terminal stays up, like typing that didn't arrive.
  var problem: String?
  var control: Sticky = .off
  var alt: Sticky = .off
  var selecting = false
  var editingSnippets = false
  /// The snippets panel over the bottom of the screen, which takes the keyboard's place.
  var panelOpen = false
  /// Whether the keyboard is up, so the bar rides on it or sits at the foot of the screen.
  var keyboardShown = false
  private(set) var listening = false

  /// The canvas drawing this terminal, once it's on screen.
  @ObservationIgnored weak var canvas: TerminalCanvas? {
    didSet { canvas?.terminal = terminal }
  }

  @ObservationIgnored private var task: Task<Void, Never>?
  @ObservationIgnored private lazy var input = InputQueue(
    send: { [transport] in try await transport.input($0) },
    failed: { [weak self] error in
      Task { @MainActor in self?.problem = "What you typed didn't arrive: \(error.localizedDescription)" }
    })
  @ObservationIgnored private var size = (columns: 80, rows: 24)
  @ObservationIgnored private var replaying = false
  @ObservationIgnored private var voice: VoiceEngine?
  @ObservationIgnored private var resizing: Task<Void, Never>?
  /// The canvas has said what fits it, so there's a size worth asking for.
  @ObservationIgnored private var measured = false

  init(transport: any TerminalTransport, theme: VisorTheme) throws {
    terminal = try Terminal(columns: 80, rows: 24)
    palette = .visor(theme)
    self.transport = transport
    adopt(terminal)
  }

  private func adopt(_ terminal: Terminal) {
    terminal.titleChanged = { [weak self] title in self?.title = title }
    terminal.setPalette(palette)

    // A mirrored terminal answers a program's questions on the Mac. A Visor shell's get answers here,
    // except while the server replays what the shell printed before, which asked its questions long ago.
    guard !transport.mirrored else { return }

    terminal.reply = { [weak self] bytes in
      guard let self, !replaying else { return }

      send(bytes)
    }
  }

  func apply(_ theme: VisorTheme) {
    palette = .visor(theme)
    terminal.setPalette(palette)
    canvas?.setNeedsDisplay()
  }

  // MARK: The connection

  func start() {
    guard task == nil else { return }

    task = Task { [weak self] in
      guard let self else { return }

      await TerminalLink.follow(
        transport, size: { TerminalSize(columns: self.size.columns, rows: self.size.rows) }, receive: self.receive)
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

  func reconnect() {
    stop()
    start()
  }

  private func receive(_ event: TerminalLinkEvent) {
    switch event {
    case .output(let output): show(output)
    case .reconnecting: status = .reconnecting
    case .failed(let message): status = .failed(message)
    }
  }

  private func show(_ output: TerminalOutput) {
    switch output {
    case .opened(let folder): self.folder = folder
    case .replay(let bytes):
      replaying = true
      terminal.reset()
      terminal.write(bytes)
      replaying = false
      opened()
    case .snapshot(let bytes): restore(Array(bytes))
    case .data(let bytes): terminal.write(bytes)
    case .resize(let columns, let rows): terminal.resize(columns: columns, rows: rows, cellWidth: 8, cellHeight: 16)
    case .exit: status = .ended
    }

    canvas?.setNeedsDisplay()
  }

  // A snapshot this version can't read leaves the screen as it was and says so.
  private func restore(_ bytes: [UInt8]) {
    guard let restored = try? Terminal.restore(snapshot: bytes) else {
      status = .failed("This version of the app can't read Rex's terminal.")

      return
    }

    terminal = restored.terminal
    adopt(restored.terminal)

    if restored.length < bytes.count { terminal.write(bytes[restored.length...]) }

    canvas?.terminal = restored.terminal
    opened()
  }

  // A connection's first screen is up. The grid may have changed since it opened, and a Rex pane
  // takes the phone's size only once its stream is open.
  private func opened() {
    status = .live
    problem = nil
    askForSize()
  }

  // MARK: Typing

  func send(_ bytes: [UInt8]) {
    let text = String(decoding: bytes, as: UTF8.self)

    Task { await input.type(text) }
  }

  /// The grid changed size; the program hears once it settles.
  func resized(columns: Int, rows: Int) {
    size = (columns, rows)
    measured = true

    guard status == .live else { return }

    askForSize()
  }

  // A drag of the keyboard or a pinch changes the size many times; only where it stops is sent.
  private func askForSize() {
    guard measured else { return }

    let size = TerminalSize(columns: size.columns, rows: size.rows)
    let transport = transport

    resizing?.cancel()
    resizing = Task {
      do {
        try await Task.sleep(for: .milliseconds(150))
        try await transport.resize(size)
      } catch {
        // A newer size, or leaving the screen, cancels the request on its way.
        guard !Task.isCancelled else { return }

        problem = "The terminal didn't take the new size: \(error.localizedDescription)"
      }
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

  func hideKeyboard() { _ = canvas?.resignFirstResponder() }

  func showKeyboard() { _ = canvas?.becomeFirstResponder() }

  /// A key from the bar or the pad, with the bar's held modifiers added.
  func press(_ key: TerminalKey, _ modifiers: TerminalModifiers = []) { canvas?.press(key, modifiers: modifiers) }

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
    canvas?.setNeedsDisplay()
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
}
