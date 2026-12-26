import Observation
import SwiftUI
import TerminalCore
import VisorKit

#if canImport(UIKit)
  import UIKit
#endif

@Observable
final class TerminalSession {
  enum Status: Equatable {
    case connecting, live, reconnecting, ended
    case failed(String)
  }

  private(set) var terminal: Terminal
  let transport: any TerminalTransport
  private(set) var status: Status = .connecting
  private(set) var directory: String?
  private(set) var foreground: TerminalForeground?
  private(set) var title = ""
  private(set) var palette: TerminalPalette
  private(set) var selection: TerminalColor
  var problem: String?
  private(set) var dropped: String?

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
  @ObservationIgnored private var resizing: Task<Void, Never>?
  @ObservationIgnored private var measured = false
  @ObservationIgnored private var held: Task<Void, Never>?
  @ObservationIgnored private var hearing = TerminalHearing()

  var columns: Int? { measured ? size.columns : nil }

  init(transport: any TerminalTransport, theme: VisorTheme) throws {
    terminal = try Terminal(columns: 80, rows: 24)
    palette = .visor(theme)
    selection = TerminalPalette.selection(theme)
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
    selection = TerminalPalette.selection(theme)
    terminal.setPalette(palette)
    canvas?.markDirty()
  }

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
  }

  func pause() {
    stop()
    status = .reconnecting
  }

  func reconnect() {
    stop()
    hearing.startOver()
    start()
  }

  /// Connects again at once when the connection is lost, or may be.
  func wake() {
    if status == .reconnecting || status == .live && hearing.quiet() { reconnect() }
  }

  private func receive(_ event: TerminalLinkEvent) {
    switch event {
    case .output(let output):
      hearing.hear(output)

      if output != .ping { show(output) }
    case .reconnecting(let problem):
      hearing.startOver()
      status = .reconnecting
      dropped = problem?.message
    case .failed(let message): status = .failed(message)
    }
  }

  private func show(_ output: TerminalOutput) {
    switch output {
    case .opened(let directory): self.directory = directory
    case .replay(let bytes):
      replaying = true
      terminal.reset()
      terminal.write(bytes)
      replaying = false
      opened()
    case .snapshot(let bytes): restore(Array(bytes))
    case .data(let bytes): terminal.write(bytes)
    case .resize(let columns, let rows): terminal.resize(columns: columns, rows: rows)
    case .foreground(let foreground): self.foreground = foreground
    case .exit: status = .ended
    case .ping: break
    }

    redraw()
  }

  // oxlint-disable-next-line visor/comments -- Rex sends a program's output in pieces of about 1 KB
  // A full-screen repaint comes in ten pieces or more, so drawing each as it lands shows half of one. The screen is
  // still drawn ten times a second when a program never lets it go, or starts each repaint as the last one ends.
  private func redraw() {
    guard terminal.holdsScreen else {
      held?.cancel()
      held = nil
      canvas?.markDirty()

      return
    }

    guard held == nil else { return }

    held = Task { [weak self] in
      try? await Task.sleep(for: .milliseconds(100))

      guard !Task.isCancelled, let self else { return }

      held = nil
      canvas?.markDirty()
    }
  }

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
    dropped = nil
    askForSize()
  }

  func send(_ bytes: [UInt8]) {
    guard !bytes.isEmpty else { return }

    let text = String(decoding: bytes, as: UTF8.self)

    problem = nil

    Task { await input.type(text) }
  }

  func scroll(_ turns: [UInt8]) {
    let text = String(decoding: turns, as: UTF8.self)

    problem = nil

    Task { await input.scroll(text) }
  }

  @discardableResult
  func send(steps: [TerminalChatKeyStep], message: TerminalChatSent? = nil) async -> Bool {
    problem = nil
    await input.flushed()

    do {
      try await transport.keys(steps, message: message)

      return true
    } catch {
      problem = "What you typed didn't arrive: \(error.localizedDescription)"

      return false
    }
  }

  func sendNow() async {
    problem = nil
    await input.flushed()

    do {
      try await transport.sendNow()
    } catch {
      problem = "Send now didn't arrive: \(error.localizedDescription)"
    }
  }

  func resized(columns: Int, rows: Int) {
    size = (columns, rows)
    measured = true

    guard status == .live else { return }

    askForSize()
  }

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
        guard !Task.isCancelled else { return }

        problem = "The terminal didn't take the new size: \(error.localizedDescription)"
      }
    }
  }

  #if canImport(UIKit)
    func paste() {
      guard let text = UIPasteboard.general.string else { return }

      paste(text)
    }
  #endif

  func paste(_ text: String) {
    guard !text.isEmpty else { return }

    send(terminal.paste(text))
  }
}
