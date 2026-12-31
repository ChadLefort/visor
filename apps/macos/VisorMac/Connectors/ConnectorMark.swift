import SwiftUI
import VisorKit

struct ConnectorMark: View {
  let connector: Connector

  var body: some View {
    Image(asset).resizable().scaledToFit().foregroundStyle(Palette.text).frame(width: 22, height: 22)
      .frame(width: 40, height: 40)
      .background(Palette.text.opacity(0.07), in: .rect(cornerRadius: Space.rowRadius))
      .accessibilityHidden(true)
  }

  private var asset: String {
    switch connector {
    case .beszel: "Brand-Beszel"
    case .discord: "Brand-Discord"
    case .google: "Brand-Google"
    case .homeAssistant: "Brand-HomeAssistant"
    case .homepage: "Brand-Homepage"
    case .immich: "Brand-Immich"
    case .vault: "Brand-Vaultwarden"
    }
  }
}

struct ConnectorStatus: View {
  let connection: Connection

  var body: some View {
    HStack(spacing: Space.xs) {
      Circle().fill(tint).frame(width: 8, height: 8).accessibilityHidden(true)
      Text(connection.state == .on ? "Connected" : connection.text).lineLimit(1)
    }
    .font(.desk(.note))
    .foregroundStyle(connection.state == .error ? Palette.red : Palette.muted)
  }

  private var tint: Color {
    switch connection.state {
    case .on: Palette.accent
    case .error: Palette.red
    case .connecting, .off, .unknown: Palette.dim
    }
  }
}

struct ConnectorNotice: View {
  let problem: String
  let fix: () -> Void

  var body: some View {
    HStack(spacing: Space.sm) {
      Image(systemName: "exclamationmark.circle").font(.system(size: 15)).foregroundStyle(Palette.red)
        .accessibilityHidden(true)
      Text(problem).font(.desk(.body)).foregroundStyle(Palette.text).fixedSize(horizontal: false, vertical: true)
      Spacer(minLength: Space.md)
      Button("Fix it", action: fix).buttonStyle(BoardButtonStyle())
    }
    .padding(.leading, Space.md)
    .padding(.trailing, Space.sm)
    .padding(.vertical, Space.sm)
    .background(Palette.red.opacity(0.06), in: .rect(cornerRadius: Space.groupRadius))
    .overlay { RoundedRectangle(cornerRadius: Space.groupRadius).strokeBorder(Palette.red.opacity(0.4)) }
  }
}
