import AppKit
import SwiftUI
import VisorKit

extension View {
  func answersPaneCommands() -> some View { modifier(PaneHostLink()) }
}

private struct PaneHostLink: ViewModifier {
  private struct Held: Equatable {
    let origin: URL?
    let awake: Bool
  }

  @Environment(AppModel.self) private var app
  @State private var awake = true

  func body(content: Content) -> some View {
    let workspace = NSWorkspace.shared.notificationCenter

    content
      .task(id: Held(origin: app.client?.server.origin, awake: awake)) { await answer() }
      .onReceive(workspace.publisher(for: NSWorkspace.willSleepNotification)) { _ in awake = false }
      .onReceive(workspace.publisher(for: NSWorkspace.didWakeNotification)) { _ in awake = true }
      .onReceive(NotificationCenter.default.publisher(for: NSWindow.didBecomeKeyNotification)) { note in
        guard let window = note.object as? NSWindow, PaneWindows.shared.holdsPanes(window), let client = app.client,
          !PaneStore.capturing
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
    guard awake, let client = app.client, !PaneStore.capturing else { return }

    let host = PaneInstall.id
    let (commands, sent) = AsyncStream<SentPaneCommand>.makeStream()
    let stream = client.paneCommands(host: host)

    stream.start { event in
      if let command = SentPaneCommand(event) { sent.yield(command) }
    }

    defer { stream.stop() }

    for await command in commands where !command.lapsed() {
      let outcome = await PaneCommandRunner(app: app, store: .shared).run(command.command)

      try? await client.answer(command, host: host, outcome)
    }
  }
}
