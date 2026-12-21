import SwiftUI
import TerminalCore
import VisorKit

struct TerminalPane: View {
  let model: TerminalPaneModel
  var active = true
  @Environment(AppModel.self) private var app
  @Environment(\.paneModel) private var pane

  var body: some View {
    @Bindable var model = model
    let keyed =
      active && !PaneMap.shared.open && !app.paletteOpen && !Keyboard.shared.guideOpen && app.compose == nil

    Group {
      if let session = model.session {
        TerminalSurface(session: session, fontSize: $model.fontSize, active: keyed)
          .id(ObjectIdentifier(session))
          .padding(.horizontal, 10)
          .padding(.vertical, 8)
          .background { if pane == nil { TerminalBackdrop(palette: session.palette) } }
          .overlay(alignment: model.activity == .ended ? .bottom : .top) {
            TerminalNotice(model: model, session: session)
          }
      } else if case .failed(let message) = model.activity {
        ContentUnavailableView {
          Label("The terminal didn't start", systemImage: "apple.terminal")
        } description: {
          Text(message)
        } actions: {
          Button("Try Again") { model.open(app) }.buttonStyle(BoardButtonStyle(prominent: true))
        }
      } else {
        LoadingRing()
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .task { model.open(app) }
    .onChange(of: active, initial: true) { model.watched = active }
    .onChange(of: ThemeStore.shared.theme) { _, theme in model.session?.apply(theme) }
    .id(ObjectIdentifier(model))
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
  @Environment(\.paneModel) private var pane

  var body: some View {
    if model.activity == .ended, model.ownsShell {
      let keys = Keyboard.shared.preferences.keys

      HStack(spacing: Space.sm) {
        Text("The shell ended.")

        Button {
          model.restart()
        } label: {
          HStack(spacing: Space.xs) {
            Text("New Shell")

            PaneKeyCap(text: KeyChord.plain("Enter").macLabel, tint: Palette.onAccent)
          }
        }
        .buttonStyle(BoardButtonStyle(prominent: true, height: 26))
        .keyboardShortcut(.defaultAction)

        if let pane {
          Button {
            PaneStore.shared.close(pane.id)
          } label: {
            HStack(spacing: Space.xs) {
              Text("Close Pane")

              if let key = keys.labels("panes.close").first { PaneKeyCap(text: key) }
            }
          }
          .buttonStyle(BoardButtonStyle(height: 26))
        }
      }
      .modifier(TerminalNoticeLook())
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

  func makeNSView(context: Context) -> TerminalCanvas {
    let canvas = TerminalCanvas()

    canvas.fontSize = fontSize
    canvas.selectionColor = session.selection
    canvas.fixedGrid = session.transport.mirrored
    canvas.send = { [weak session] in session?.send($0) }
    canvas.paste = { [weak session] in session?.paste($0) }
    // oxlint-disable-next-line visor/comments -- the server replays a shell's output at the width it was printed
    // The stream opens once the canvas knows its size, so a shell that was already running replays into a
    // terminal as wide as the one it printed to, not into the 80 columns a terminal has before it is laid out.
    canvas.onResize = { [weak session] in
      session?.resized(columns: $0, rows: $1)
      session?.start()
    }
    canvas.onFontSize = { size in fontSize = Double(size) }
    canvas.wantsKeys = active
    session.canvas = canvas

    return canvas
  }

  func updateNSView(_ canvas: TerminalCanvas, context: Context) {
    canvas.fontSize = CGFloat(fontSize)
    canvas.selectionColor = session.selection
    canvas.acceptsInput = session.status != .ended
    canvas.wantsKeys = active
  }
}
