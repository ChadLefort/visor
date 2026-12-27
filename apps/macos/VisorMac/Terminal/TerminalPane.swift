import SwiftUI
import TerminalCore
import VisorKit

struct TerminalPane: View {
  let model: TerminalPaneModel
  var active = true
  var backdrop = false
  var onFocus: (() -> Void)?
  var onNavigate: ((PaneSide) -> Bool)?
  @Environment(AppModel.self) private var app
  @Environment(Keyboard.self) private var keyboard
  @Environment(PaneStore.self) private var paneStore
  @Environment(\.paneModel) private var pane

  var body: some View {
    @Bindable var model = model
    let keyed =
      active && !PaneMap.shared.open && !app.paletteOpen && !keyboard.guideOpen && app.compose == nil
      && paneStore.closing == nil && paneStore.renamingTab == nil
    let chatting = model.showsChat

    Group {
      if let session = model.session {
        ZStack {
          TerminalSurface(
            session: session, fontSize: $model.fontSize, active: keyed && !chatting, covered: chatting,
            onFocus: onFocus, onNavigate: onNavigate, openLink: model.openLink, findFile: model.file
          )
          .id(ObjectIdentifier(session))
          .padding(.horizontal, 10)
          .padding(.vertical, 8)
          .opacity(chatting ? 0 : 1)
          .allowsHitTesting(!chatting)
          .accessibilityHidden(chatting)

          if chatting, let target = model.chatTarget {
            TerminalPaneChat(
              terminal: model, session: target.session, client: target.client, source: target.source, active: active,
              onFocus: onFocus
            )
          }
        }
        .background { if !chatting, pane == nil || backdrop { TerminalBackdrop(palette: session.palette) } }
        .overlay(alignment: model.activity == .ended ? .bottom : .top) {
          TerminalNotice(model: model, session: session, active: keyed)
        }
      } else if case .failed(let message) = model.activity {
        TerminalFailureView(model: model, message: message)
      } else {
        LoadingRing()
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .task { model.open(app) }
    .onAppear { model.watched = active }
    .onDisappear { model.watched = false }
    .onChange(of: active, initial: true) { model.watched = active }
    .onChange(of: chatting) { if !chatting { model.chat.stop() } }
    .onChange(of: ThemeStore.shared.theme) { _, theme in model.session?.apply(theme) }
    .wakes(model.session)
    .id(ObjectIdentifier(model))
  }
}

private struct TerminalFailureView: View {
  let model: TerminalPaneModel
  let message: String
  @Environment(AppModel.self) private var app
  @Environment(PaneStore.self) private var paneStore
  @State private var detached: [PaneShell] = []

  var body: some View {
    VStack(spacing: Space.md) {
      ContentUnavailableView {
        Label("The terminal didn't start", systemImage: "apple.terminal")
      } description: {
        Text(message)
      } actions: {
        Button("Try again") { model.open(app) }.buttonStyle(BoardButtonStyle(prominent: true))
      }
      .fixedSize(horizontal: false, vertical: true)

      if !detached.isEmpty {
        VStack(alignment: .leading, spacing: Space.xs) {
          Text("DETACHED TERMINALS")
            .font(.system(size: 11.5, weight: .semibold))
            .tracking(0.5)
            .foregroundStyle(Palette.dim)

          ForEach(detached) { shell in
            HStack(spacing: Space.sm) {
              VStack(alignment: .leading, spacing: 2) {
                Text(shell.program.isEmpty ? "Shell" : shell.program)
                  .font(.system(size: 13, weight: .medium))
                  .foregroundStyle(Palette.text)
                Text(TerminalPaneModel.short(shell.folder))
                  .font(.mono(11.5))
                  .foregroundStyle(Palette.dim)
                  .lineLimit(1)
                  .truncationMode(.head)
              }

              Spacer(minLength: 0)

              Button("Attach") { model.attach(shell.id, folder: shell.folder) }
                .buttonStyle(BoardButtonStyle(small: true))

              Button("End") {
                Task {
                  await paneStore.endShell(shell.id)
                  detached = await paneStore.detachedShells()
                }
              }
              .buttonStyle(BoardButtonStyle(small: true))
            }
            .padding(.horizontal, Space.sm)
            .padding(.vertical, Space.xs)
            .background(Palette.text.opacity(0.04), in: RoundedRectangle(cornerRadius: 8, style: .continuous))
          }
        }
        .frame(maxWidth: 420)
        .padding(.horizontal, Space.lg)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .task { detached = await paneStore.detachedShells() }
  }
}

// oxlint-disable-next-line visor/comments -- the canvas draws no background, so the window's opacity shows through
/// The canvas leaves its default background to what is behind it, so it follows the window's opacity like every
/// other layer: a pane's own surface inside a pane, and this where the terminal stands alone.
private struct TerminalBackdrop: View {
  let palette: TerminalPalette

  var body: some View {
    Color.clear.windowSurface(Color(nsColor: palette.background.platformColor), in: Rectangle())
  }
}

private struct TerminalNotice: View {
  let model: TerminalPaneModel
  let session: TerminalSession
  let active: Bool
  @Environment(Keyboard.self) private var keyboard
  @Environment(PaneStore.self) private var paneStore
  @Environment(\.paneModel) private var pane
  @Environment(\.paneWidth) private var paneWidth

  var body: some View {
    if model.activity == .ended, model.ownsShell {
      let narrow = (paneWidth ?? 500) < 400
      let shape = RoundedRectangle(cornerRadius: narrow ? 14 : 999, style: .continuous)

      Group {
        if narrow {
          VStack(spacing: Space.xs) {
            Text("The shell ended.").fixedSize()
            endedButtons
          }
        } else {
          HStack(spacing: Space.sm) {
            Text("The shell ended.").fixedSize()
            endedButtons
          }
        }
      }
      .font(.system(size: 12))
      .foregroundStyle(Palette.muted)
      .padding(.horizontal, 12)
      .padding(.vertical, narrow ? 8 : 6)
      .controlGlass(in: shape)
      .padding(12)
    } else if let text {
      Text(text)
        .modifier(TerminalNoticeLook())
        .task(id: model.renewed) {
          guard model.renewed else { return }

          try? await Task.sleep(for: .seconds(6))

          if !Task.isCancelled { model.settled() }
        }
    }
  }

  private var endedButtons: some View {
    let keys = keyboard.preferences.keys

    return HStack(spacing: Space.xs) {
      Button {
        model.restart()
      } label: {
        HStack(spacing: Space.xs) {
          Text("New shell").fixedSize()
          prominentKeyCap(KeyChord.plain("Enter").macLabel)
        }
      }
      .buttonStyle(BoardButtonStyle(prominent: true, small: true))
      .fixedSize()
      .keyboardShortcut(active ? .defaultAction : nil)

      if let pane {
        Button {
          paneStore.close(pane.id)
        } label: {
          HStack(spacing: Space.xs) {
            Text("Close pane").fixedSize()

            if let key = keys.labels("panes.close").first { PaneKeyCap(text: key) }
          }
        }
        .buttonStyle(BoardButtonStyle(small: true))
        .fixedSize()
      }
    }
  }

  private func prominentKeyCap(_ text: String) -> some View {
    let shape = RoundedRectangle(cornerRadius: 5, style: .continuous)

    return Text(text)
      .font(.system(size: 11, weight: .medium))
      .foregroundStyle(Palette.onAccent)
      .padding(.horizontal, 5)
      .frame(minWidth: 20, minHeight: 20)
      .background(Palette.onAccent.opacity(0.14), in: shape)
      .overlay { shape.strokeBorder(Palette.onAccent.opacity(0.2)) }
  }

  private var text: String? {
    switch model.activity {
    case .reconnecting: session.dropped.map { "Reconnecting: \($0)" } ?? "Reconnecting"
    case .ended: model.mirrorsRex ? "The pane closed." : "The shell ended."
    case .failed(let message): message
    case .starting, .live: session.problem ?? (model.renewed ? "New shell. The last one ended with Visor." : nil)
    }
  }
}

private struct TerminalNoticeLook: ViewModifier {
  func body(content: Content) -> some View {
    content
      .font(.system(size: 12))
      .foregroundStyle(Palette.muted)
      .padding(.horizontal, 12)
      .padding(.vertical, 6)
      .controlGlass(in: Capsule())
      .padding(12)
  }
}

private struct TerminalSurface: NSViewRepresentable {
  let session: TerminalSession
  @Binding var fontSize: Double
  let active: Bool
  let covered: Bool
  let onFocus: (() -> Void)?
  let onNavigate: ((PaneSide) -> Bool)?
  let openLink: (URL) -> Void
  let findFile: (String) -> URL?

  func makeNSView(context: Context) -> TerminalCanvas {
    let canvas = TerminalCanvas()

    canvas.fontSize = fontSize
    canvas.selectionColor = session.selection
    canvas.fixedGrid = session.transport.mirrored
    canvas.send = { [weak session] in session?.send($0) }
    canvas.sendTurns = { [weak session] in session?.scroll($0) }
    canvas.paste = { [weak session] in session?.paste($0) }
    // oxlint-disable-next-line visor/comments -- the server replays a shell's output at the width it was printed
    // The stream opens once the canvas knows its size, so a shell that was already running replays into a
    // terminal as wide as the one it printed to, not into the 80 columns a terminal has before it is laid out.
    canvas.onResize = { [weak session] in
      session?.resized(columns: $0, rows: $1)
      session?.start()
    }
    canvas.onFontSize = { size in fontSize = Double(size) }
    canvas.openLink = openLink
    canvas.findFile = findFile
    canvas.onFocus = onFocus
    canvas.onNavigate = onNavigate
    canvas.covered = covered
    canvas.wantsKeys = active
    session.canvas = canvas

    return canvas
  }

  func updateNSView(_ canvas: TerminalCanvas, context: Context) {
    canvas.fontSize = CGFloat(fontSize)
    canvas.selectionColor = session.selection
    canvas.acceptsInput = session.status != .ended
    canvas.onFocus = onFocus
    canvas.onNavigate = onNavigate
    canvas.covered = covered
    canvas.wantsKeys = active
  }
}
