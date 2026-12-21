import SwiftUI
import VisorKit

struct VmDesktopPane: View {
  @Environment(AppModel.self) private var app
  let model: VmDesktopPaneModel

  var body: some View {
    VStack(spacing: 0) {
      toolbar
      Divider().overlay(Palette.borderSubtle)
      stage
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
    .background(Palette.panel)
    .task(id: app.server?.origin) {
      if case .idle = model.phase {
        model.connect(using: app)
      }
    }
  }

  private var toolbar: some View {
    HStack(spacing: Space.sm) {
      HStack(spacing: Space.xs) {
        Circle()
          .fill(statusColor)
          .frame(width: 8, height: 8)
        Text(model.title)
          .font(.system(size: 13, weight: .semibold))
          .foregroundStyle(Palette.text)
        if let subtitle = model.subtitle {
          Text(subtitle)
            .font(.mono(12))
            .foregroundStyle(Palette.dim)
        }
      }

      Spacer(minLength: Space.xs)

      if model.isConnected {
        Button("Send Clipboard", systemImage: "doc.on.clipboard") {
          model.sendClipboardNow()
        }
        .buttonStyle(ToolbarButtonStyle(iconOnly: true))
        .hint("Send Mac clipboard to VM")

        Button("Refresh Screen", systemImage: "arrow.clockwise") {
          model.requestFullUpdate()
        }
        .buttonStyle(ToolbarButtonStyle(iconOnly: true))
        .hint("Refresh desktop frame")
      }

      Button("Reconnect", systemImage: "bolt.horizontal") {
        model.connect(using: app)
      }
      .buttonStyle(ToolbarButtonStyle(iconOnly: true))
      .hint("Reconnect to VM desktop")
    }
    .padding(.horizontal, Space.lg)
    .frame(height: 46)
  }

  private var statusColor: Color {
    switch model.phase {
    case .connected: Palette.green
    case .idle, .startingVm, .connectingVnc: Palette.yellow
    case .noDesktop, .remoteBackend, .failed: Palette.red
    }
  }

  @ViewBuilder
  private var stage: some View {
    switch model.phase {
    case .idle, .startingVm:
      statusMessage(
        title: "Starting \(model.title) desktop…",
        detail: "Starting the VM and desktop relay can take a minute.",
        working: true
      )
    case .connectingVnc:
      statusMessage(
        title: "Connecting to \(model.title)…",
        detail: "Completing VNC handshake on local relay.",
        working: true
      )
    case .connected:
      VncCanvasView(model: model)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    case .noDesktop(let message):
      statusMessage(
        symbol: "display.trianglebadge.exclamationmark",
        title: "No desktop layer",
        detail: message,
        danger: true
      ) {
        Button("Try Again") { model.connect(using: app) }
          .buttonStyle(BoardButtonStyle(prominent: true))
      }
    case .remoteBackend:
      statusMessage(
        symbol: "network.slash",
        title: "VM desktop is available on local Visor only",
        detail:
          "The VM desktop relay listens on loopback (127.0.0.1) on the server's machine, so it cannot be reached over a remote Visor connection."
      )
    case .failed(let message):
      statusMessage(
        symbol: "exclamationmark.circle",
        title: "Couldn't connect to \(model.title)",
        detail: message,
        danger: true
      ) {
        Button("Reconnect") { model.connect(using: app) }
          .buttonStyle(BoardButtonStyle(prominent: true))
      }
    }
  }

  private func statusMessage<Action: View>(
    symbol: String? = nil,
    title: String,
    detail: String? = nil,
    danger: Bool = false,
    working: Bool = false,
    @ViewBuilder action: () -> Action = { EmptyView() }
  ) -> some View {
    VStack(spacing: Space.sm) {
      if working {
        LoadingRing()
      } else if let symbol {
        Image(systemName: symbol)
          .font(.system(size: 28, weight: .regular))
          .foregroundStyle(danger ? Palette.red : Palette.muted)
      }

      Text(title)
        .font(.system(size: 14, weight: .semibold))
        .foregroundStyle(Palette.text)

      if let detail, !detail.isEmpty {
        Text(detail)
          .font(.system(size: 12.5))
          .foregroundStyle(Palette.muted)
          .frame(maxWidth: 420)
          .fixedSize(horizontal: false, vertical: true)
      }

      action().padding(.top, Space.xs)
    }
    .multilineTextAlignment(.center)
    .padding(Space.xl)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }
}
