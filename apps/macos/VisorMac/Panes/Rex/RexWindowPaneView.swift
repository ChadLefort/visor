import SwiftUI
import TerminalCore
import VisorKit

struct RexWindowPaneView: View {
  let model: RexWindowPaneModel
  let pane: PaneModel
  let active: Bool
  @Environment(AppModel.self) private var app
  @Environment(PaneStore.self) private var paneStore

  var body: some View {
    Group {
      if model.loading && model.panes.isEmpty {
        LoadingRing()
      } else if let failure = model.failure {
        ContentUnavailableView {
          Label("Couldn't connect to Rex", systemImage: "apple.terminal")
        } description: {
          Text(failure)
        } actions: {
          Button("Try again") { model.retry() }.buttonStyle(BoardButtonStyle(prominent: true))
        }
      } else if model.closedInRex {
        ContentUnavailableView {
          Label("This Rex window closed", systemImage: "apple.terminal")
        } description: {
          Text("The window is no longer running in Rex.")
        } actions: {
          Button("Pick something else") { pane.showPicker() }.buttonStyle(BoardButtonStyle(prominent: true))

          Button("Close pane") { paneStore.close(pane.id) }.buttonStyle(BoardButtonStyle())
        }
      } else if let window = model.window {
        VStack(spacing: 0) {
          bodyContent(window)
            .frame(maxWidth: .infinity, maxHeight: .infinity)

          if model.connectionState != .live { RexPaneTrouble(state: model.connectionState) }
        }
      } else {
        LoadingRing()
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .task { model.open(app) }
    .id(ObjectIdentifier(model))
  }

  @ViewBuilder
  private func bodyContent(_ window: RexSessions.Window) -> some View {
    if window.panes.count == 1, let only = window.panes.first, let terminal = model.panes[only.id] {
      TerminalPane(
        model: terminal, active: active, backdrop: true,
        onFocus: { focus(only.id) },
        onNavigate: { PaneKeys.navigate($0) }
      )
      .frame(maxWidth: .infinity, maxHeight: .infinity)
    } else {
      GeometryReader { proxy in
        let frames = window.resolvedFrames(in: CGRect(origin: .zero, size: proxy.size), gap: 8)
        let focused = model.focusedBlock ?? window.shown

        ZStack(alignment: .topLeading) {
          ForEach(Array(window.stacked.enumerated()), id: \.element.id) { index, rexPane in
            if let terminal = model.panes[rexPane.id], let frame = frames[rexPane.id] {
              let isFocused = rexPane.id == focused

              RexNestedPaneBox(
                number: index + 1, pane: rexPane, terminal: terminal, status: model.status(of: rexPane),
                focused: isFocused, outerActive: active,
                onFocus: { focus(rexPane.id) },
                onNavigate: { PaneKeys.navigate($0) }
              )
              .frame(width: max(0, frame.width), height: max(0, frame.height))
              .offset(x: frame.minX, y: frame.minY)
            }
          }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      }
      .padding(8)
    }
  }

  private func focus(_ block: String) {
    model.focus(block)

    if paneStore.shown.focused != pane.id, !paneStore.floats(pane.id) {
      paneStore.focus(pane.id, keys: false)
    }
  }
}

private struct RexNestedPaneBox: View {
  let number: Int
  let pane: RexSessions.Pane
  let terminal: TerminalPaneModel
  let status: RexStatus
  let focused: Bool
  let outerActive: Bool
  let onFocus: () -> Void
  let onNavigate: (PaneSide) -> Bool

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 8, style: .continuous)
    let lit = focused && outerActive
    let background =
      terminal.showsChat
      ? Palette.bg : terminal.session.map { Color(nsColor: $0.palette.background.platformColor) } ?? Palette.bg

    VStack(spacing: 0) {
      HStack(spacing: 6) {
        Text("\(number) \(paneTitle)")
          .font(.mono(.caption, weight: .medium))
          .foregroundStyle(lit ? Palette.text : Palette.dim)
          .lineLimit(1)

        Spacer(minLength: 4)

        TerminalChatSwitch(terminal: terminal, side: 20, toggled: onFocus)
        RexStatusMark(status: status)
      }
      .padding(.horizontal, 10)
      .frame(height: 24)
      .overlay(alignment: .bottom) { Palette.text.opacity(0.05).frame(height: 1) }
      .contentShape(.rect)
      .onTapGesture(perform: onFocus)

      TerminalPane(
        model: terminal, active: lit, backdrop: false, onFocus: onFocus, onNavigate: onNavigate
      )
      .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
    .windowSurface(background, in: shape)
    .clipShape(shape)
    .overlay {
      shape.strokeBorder(lit ? Palette.accent.opacity(0.67) : Palette.text.opacity(0.06), lineWidth: 1)
        .allowsHitTesting(false)
    }
    .animation(DeskMotion.hover, value: lit)
  }

  private var paneTitle: String {
    if !pane.label.isEmpty { return pane.label }

    if let program = pane.program, !program.isEmpty { return program }

    return pane.unnamed(number)
  }
}

private struct RexPaneTrouble: View {
  let state: RexWindowPaneModel.ConnectionState

  var body: some View {
    HStack(spacing: 6) {
      Circle().fill(dotColor).frame(width: 7, height: 7)
      Text(statusText)
      Spacer(minLength: 0)
    }
    .font(.desk(.caption))
    .foregroundStyle(Palette.dim)
    .lineLimit(1)
    .padding(.horizontal, 14)
    .frame(height: 30)
  }

  private var dotColor: Color {
    switch state {
    case .live: Palette.accent
    case .connecting, .reconnecting: Palette.yellow
    case .closed, .failed: Palette.red
    }
  }

  private var statusText: String {
    switch state {
    case .live: "Live from Rex"
    case .connecting: "Connecting to Rex…"
    case .reconnecting: "Reconnecting to Rex…"
    case .closed: "Window closed in Rex"
    case .failed: "Rex disconnected"
    }
  }
}
