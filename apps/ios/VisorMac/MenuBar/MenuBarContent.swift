import AppKit
import SwiftUI
import VisorKit

struct MenuBarContent: View {
  @Environment(AppModel.self) private var app
  @Environment(Keyboard.self) private var keyboard
  @Environment(\.openWindow) private var openWindow
  @Environment(\.dismiss) private var dismiss
  @State private var settings = SettingsStore()

  private static let shown = 6

  private var unavailable: Bool {
    app.signedOut || app.localBackend.busy || app.localBackend.stopped || app.localBackend.failure != nil
  }

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xxs) {
      if let problem = app.localBackend.failure {
        Text(problem.title).font(.system(size: 13)).foregroundStyle(Palette.red)
          .padding(Space.sm)
      } else if app.localBackend.busy {
        HStack(spacing: Space.xs) {
          LoadingRing(size: .small)
          Text(localBackendBusyCaption).font(.system(size: 13)).foregroundStyle(Palette.muted)
        }
        .padding(Space.sm)
      } else if app.localBackend.stopped {
        Text("Visor backend is stopped.").font(.system(size: 13)).foregroundStyle(Palette.muted)
          .padding(Space.sm)
      } else if app.signedOut {
        Text("Sign in to Visor in its window.").font(.system(size: 13)).foregroundStyle(Palette.muted)
          .padding(Space.sm)
      } else {
        needs
        rule
        running
        rule
      }

      command("Open Visor", shortcut: "⌘0") {}
        .keyboardShortcut("0")

      if app.showsLocalBackendControls, app.localBackend.stopped || app.localBackend.failure != nil {
        command("Start Backend", shortcut: "") { app.launchLocalBackend() }
      }

      if !unavailable {
        command("New chat", shortcut: keyboard.preferences.keys.labels("mac.new-chat").first ?? "") {
          app.compose = NewChatRequest()
        }
        command("Talk to Visor", shortcut: TalkHotKey.label ?? "", show: false) { app.summonMascot() }
        pauseRuns
      }
    }
    .padding(Space.sm)
    .frame(width: 380)
    .task(id: app.client?.server) { await settings.load(app.queries) }
  }

  private var localBackendBusyCaption: String {
    switch app.localBackend.phase {
    case .restarting: "Restarting Visor…"
    case .stopping: "Stopping Visor…"
    default: "Starting Visor…"
    }
  }

  @ViewBuilder
  private var pauseRuns: some View {
    let paused = settings.value(.automaticRunsPaused)?.bool == true

    Button {
      Task {
        await settings.load(app.queries)

        let paused = settings.value(.automaticRunsPaused)?.bool == true

        await settings.save(
          app.queries, now: paused ? [:] : [.automaticRunsPaused: .bool(true)],
          remove: paused ? [.automaticRunsPaused] : [])
      }
    } label: {
      Text(paused ? "Resume automatic runs" : "Pause automatic runs")
        .commandRow()
    }
    .buttonStyle(.plain)
    .disabled(settings.snapshot == nil)

    if let failure = settings.failure { empty(failure) }
  }

  private var rule: some View {
    Rectangle().fill(Palette.text.opacity(0.1)).frame(height: 1).padding(.horizontal, Space.sm)
      .padding(.vertical, Space.xs)
  }

  @ViewBuilder
  private var needs: some View {
    let rows = app.live.needs.rows

    heading("Needs you", count: rows.count, tint: Palette.yellow)

    if rows.isEmpty {
      empty(app.live.needsLoaded ? "Nothing needs you." : app.live.needsProblem ?? "Reading Needs you")
    }

    ForEach(rows.prefix(Self.shown)) { row in
      item(icon: NeedIcon(row: row), title: row.title, detail: row.subtitle) {
        app.showNeed(row)
      } action: {
        if let action = row.primary, action.id != NeedRow.Action.done {
          Button(action.label) { app.act(action, on: row) }
            .buttonStyle(MenuActionStyle(primary: action.id == NeedRow.Action.approve))
        }
      }
    }
  }

  @ViewBuilder
  private var running: some View {
    let running = app.dashboard?.running ?? []

    heading("Running", count: running.count, tint: Palette.accent)

    if running.isEmpty { empty("Nothing is running.") }

    ForEach(running.prefix(Self.shown)) { ticket in
      item(icon: StatusIcon(ticket: ticket), title: ticket.summary, detail: ticket.runningDetail) {
        app.showConversation(ticket.key)
      } action: {
        EmptyView()
      }
    }
  }

  private func heading(_ title: String, count: Int, tint: Color) -> some View {
    HStack(spacing: Space.xs) {
      Text(title).foregroundStyle(Palette.muted)
      if count > 0 { Text(count, format: .number).foregroundStyle(tint) }
    }
    .font(.system(size: 12, weight: .semibold))
    .padding(.horizontal, Space.sm)
    .padding(.top, Space.xs)
    .padding(.bottom, Space.xxs)
    .accessibilityAddTraits(.isHeader)
  }

  private func empty(_ words: String) -> some View {
    Text(words).font(.system(size: 12)).foregroundStyle(Palette.dim).padding(.horizontal, Space.sm)
      .padding(.vertical, Space.xxs)
  }

  private func item(
    icon: some View, title: String, detail: String, open: @escaping () -> Void,
    @ViewBuilder action: () -> some View
  ) -> some View {
    HStack(spacing: Space.sm) {
      Button {
        show(open)
      } label: {
        HStack(spacing: Space.sm) {
          icon.frame(width: 15, height: 15)

          VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.system(size: 13)).foregroundStyle(Palette.text)
            Text(detail).font(.system(size: 12)).foregroundStyle(Palette.muted)
          }
          .lineLimit(1)
          .frame(maxWidth: .infinity, alignment: .leading)
        }
        .contentShape(.rect)
      }
      .buttonStyle(.plain)

      action()
    }
    .padding(.horizontal, Space.sm)
    .padding(.vertical, Space.rowY)
    .rowHighlight()
  }

  private func command(
    _ title: String, shortcut: String, show raises: Bool = true, run: @escaping () -> Void
  ) -> some View {
    Button {
      if raises {
        show(run)
      } else {
        run()
        dismiss()
      }
    } label: {
      HStack {
        Text(title)
        Spacer()
        Text(shortcut).font(.system(size: 12)).foregroundStyle(Palette.muted)
      }
      .commandRow()
    }
    .buttonStyle(.plain)
  }

  private func show(_ action: () -> Void) {
    openWindow(id: VisorWindow.main)
    NSApp.activate()
    action()
    dismiss()
  }
}

struct MenuBarLabel: View {
  let app: AppModel

  var body: some View {
    #if DEBUG
      let _ = HitchMeter.body("MenuBarLabel")
    #endif
    let count = app.live.needs.rows.count
    let mark = Image(nsImage: Self.mark(ThemeStore.shared.theme))

    if count > 0 {
      Label {
        Text("\(count)")
      } icon: {
        mark
      }
      .labelStyle(.titleAndIcon)
      .accessibilityLabel("Visor, \(count) need you")
    } else {
      Label {
        Text("Visor")
      } icon: {
        mark
      }.labelStyle(.iconOnly)
    }
  }

  @MainActor private static var marks: [VisorTheme: NSImage] = [:]

  // oxlint-disable-next-line visor/comments -- menu bar items show images, not live views
  /// A menu bar item shows an image rather than a live view, so it's drawn once for each theme.
  @MainActor private static func mark(_ theme: VisorTheme) -> NSImage {
    if let drawn = marks[theme] { return drawn }

    // oxlint-disable-next-line visor/comments -- macOS menu bar icon size and image centring
    // The menu bar's own icons are 16 pt. The bar centres the image on the count's line box, which sits above the
    // digits' middle, so the mark is drawn half a point low in a taller image to line up with them.
    let renderer = ImageRenderer(
      content: MascotMark(halo: 0).frame(width: 16, height: 16).padding(.top, 1).frame(width: 16, height: 17))

    renderer.scale = 2

    let drawn = renderer.nsImage ?? NSImage()

    marks[theme] = drawn

    return drawn
  }
}

private struct MenuActionStyle: ButtonStyle {
  let primary: Bool

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .font(.system(size: 12, weight: .semibold))
      .foregroundStyle(primary ? Palette.onAccent : Palette.text)
      .padding(.horizontal, Space.sm)
      .frame(height: 26)
      .boardCapsule(prominent: primary, pressed: configuration.isPressed)
  }
}

extension View {
  fileprivate func commandRow() -> some View {
    font(.system(size: 13))
      .foregroundStyle(Palette.text)
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(.horizontal, Space.sm)
      .frame(height: 32)
      .rowHighlight()
  }
}
