import AppKit
import Observation
import VisorKit

@Observable
@MainActor
final class VmDesktopPaneModel {
  enum Phase: Equatable {
    case idle
    case startingVm
    case connectingVnc
    case connected(width: Int, height: Int, desktopName: String)
    case noDesktop(String)
    case remoteBackend
    case failed(String)
  }

  let folder: String
  var name: String
  private(set) var phase: Phase = .idle
  private(set) var framebuffer = VncFramebuffer()

  @ObservationIgnored var onDamaged: (([RfbRect], VncFramebuffer) -> Void)?
  @ObservationIgnored private var client: RfbClient?
  @ObservationIgnored private var sessionTask: Task<Void, Never>?
  @ObservationIgnored private var lastPasteboardChangeCount = NSPasteboard.general.changeCount
  @ObservationIgnored private var lastServerClipboard: String?

  init(folder: String, name: String) {
    self.folder = folder
    self.name = name
  }

  var stored: PaneContent { .vmDesktop(folder: folder, name: name) }

  var title: String { name.isEmpty ? "VM Desktop" : name }

  var subtitle: String? {
    switch phase {
    case .idle, .startingVm: "Starting…"
    case .connectingVnc: "Connecting…"
    case .connected(let width, let height, _): "\(width)x\(height)"
    case .noDesktop: "No desktop"
    case .remoteBackend: "Local only"
    case .failed: "Disconnected"
    }
  }

  var disconnected: Bool { sessionTask == nil }

  var isConnected: Bool {
    if case .connected = phase { true } else { false }
  }

  func connect(using app: AppModel) {
    disconnect()

    guard let server = app.server else {
      phase = .failed("Not connected to a Visor backend.")
      return
    }

    guard server.isLoopback else {
      phase = .remoteBackend
      return
    }

    guard let apiClient = app.client else {
      phase = .failed("Sign in to open the VM desktop.")
      return
    }

    phase = .startingVm

    sessionTask = Task { [weak self] in
      guard let self else { return }

      let desktop: VmDesktop

      do {
        desktop = try await VmsService.desktop(folder).run(on: apiClient)
      } catch {
        guard !Task.isCancelled else { return }

        if let error = error as? VisorError, error.status == 400 {
          phase = .noDesktop(error.message.isEmpty ? "\(name) has no desktop layer." : error.message)
        } else {
          phase = .failed(error.localizedDescription)
        }

        return
      }

      guard !Task.isCancelled else { return }

      phase = .connectingVnc
      let rfb = RfbClient(host: desktop.host, port: desktop.port, password: desktop.password)
      client = rfb
      rfb.connect()

      for await event in rfb.events {
        guard !Task.isCancelled else { break }

        handle(event)
      }
    }
  }

  func disconnect() {
    sessionTask?.cancel()
    sessionTask = nil
    client?.disconnect()
    client = nil
  }

  func end() {
    disconnect()
    onDamaged = nil
  }

  func watch(_ on: Bool) { client?.watch(on) }

  func sendPointer(buttons: UInt8, x: Int, y: Int) {
    client?.sendPointer(buttons: buttons, x: x, y: y)
  }

  func sendKey(down: Bool, keysym: UInt32) {
    client?.sendKey(down: down, keysym: keysym)
  }

  func requestFullUpdate() {
    client?.requestFullUpdate()
  }

  func syncClipboardIfNeeded() {
    let pasteboard = NSPasteboard.general
    let count = pasteboard.changeCount

    guard count != lastPasteboardChangeCount else { return }

    lastPasteboardChangeCount = count

    guard let text = pasteboard.string(forType: .string), !text.isEmpty, text != lastServerClipboard else { return }

    client?.sendCutText(text)
  }

  func sendClipboardNow() {
    let pasteboard = NSPasteboard.general
    lastPasteboardChangeCount = pasteboard.changeCount

    guard let text = pasteboard.string(forType: .string), !text.isEmpty else { return }

    client?.sendCutText(text)
  }

  private func handle(_ event: RfbEvent) {
    switch event {
    case .connected(let width, let height, let desktopName):
      framebuffer.resize(width: width, height: height)
      phase = .connected(width: width, height: height, desktopName: desktopName)
    case .framebufferUpdate(let rectangles):
      let damaged = framebuffer.apply(rectangles)

      if case .connected(_, _, let desktopName) = phase {
        phase = .connected(width: framebuffer.width, height: framebuffer.height, desktopName: desktopName)
      }

      onDamaged?(damaged, framebuffer)
    case .serverCutText(let text):
      lastServerClipboard = text
      let pasteboard = NSPasteboard.general
      pasteboard.clearContents()
      pasteboard.setString(text, forType: .string)
      lastPasteboardChangeCount = pasteboard.changeCount
    case .disconnected(let reason):
      client = nil

      if case .failed = phase { return }
      if case .noDesktop = phase { return }
      if case .remoteBackend = phase { return }

      phase = .failed(reason ?? "The desktop connection closed.")
    }
  }
}
