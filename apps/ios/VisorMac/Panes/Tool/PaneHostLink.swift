import AppKit
import SwiftUI
import VisorKit

extension View {
  func answersPaneCommands() -> some View { modifier(PaneHostLink()) }
}

private struct PaneHostLink: ViewModifier {
  private struct Held: Equatable {
    let origin: URL?
    let live: Bool
  }

  @Environment(AppModel.self) private var app
  @State private var awake = true
  @State private var open = true

  private static var enabled: Bool {
    #if DEBUG
      if UserDefaults.standard.bool(forKey: "paneHostLink") { return true }
    #endif

    return !PaneStore.capturing
  }

  private static func isMain(_ object: Any?) -> Bool {
    (object as? NSWindow)?.identifier?.rawValue.hasPrefix(VisorWindow.main) == true
  }

  func body(content: Content) -> some View {
    let workspace = NSWorkspace.shared.notificationCenter
    let center = NotificationCenter.default

    content
      .task(id: Held(origin: app.client?.server.origin, live: awake && open)) { await answer() }
      .onReceive(workspace.publisher(for: NSWorkspace.willSleepNotification)) { _ in awake = false }
      .onReceive(workspace.publisher(for: NSWorkspace.didWakeNotification)) { _ in awake = true }
      .onReceive(center.publisher(for: NSApplication.willTerminateNotification)) { _ in awake = false }
      .onReceive(center.publisher(for: NSWindow.willCloseNotification)) { note in
        if Self.isMain(note.object) { open = false }
      }
      .onReceive(center.publisher(for: NSWindow.didBecomeMainNotification)) { note in
        if Self.isMain(note.object) { open = true }
      }
      .onReceive(center.publisher(for: NSWindow.didBecomeKeyNotification)) { note in
        if Self.isMain(note.object) { open = true }

        guard let window = note.object as? NSWindow, PaneWindows.shared.holdsPanes(window), let client = app.client,
          Self.enabled
        else { return }

        let host = PaneInstall.id

        Task { try? await client.usingPanes(host: host) }
      }
      .runsPaneToolAtLaunch()
  }

  // oxlint-disable-next-line visor/comments -- -captureFrame launches come from the screenshot capture scripts
  /// Holds the stream and does each command in turn. A screenshot launch stays off it, so a real tool call never
  /// lands in a window nobody sees, and a sleeping Mac lets go of it rather than be chosen while it times out.
  private func answer() async {
    guard awake, open, let client = app.client, Self.enabled else { return }

    let host = PaneInstall.id
    let (commands, sent) = AsyncStream<SentPaneCommand>.makeStream()
    let stream = client.paneCommands(host: host)

    stream.start { event in
      if let command = SentPaneCommand(event) { sent.yield(command) }
    }

    defer {
      stream.stop()
      sent.finish()
    }

    for await command in commands where !command.lapsed() {
      let outcome = await PaneCommandRunner(app: app, store: .shared).run(command.command)

      try? await client.answer(command, host: host, outcome)
    }
  }
}
