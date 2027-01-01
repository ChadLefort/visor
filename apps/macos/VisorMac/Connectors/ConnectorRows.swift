import SwiftUI
import VisorKit

struct ConnectorRows: View {
  private static let wide: CGFloat = 860

  var title: String?
  let connectors: [Connector]
  let open: (Connector) -> Void
  @State private var width: CGFloat = 0

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if let title {
        Text(title).font(.desk(.heading, weight: .semibold)).foregroundStyle(Palette.text)
          .accessibilityAddTraits(.isHeader)
          .padding(.horizontal, SettingsCard.sides)
          .padding(.top, Space.lg)
          .padding(.bottom, Space.xs)
      }

      ForEach(Array(connectors.enumerated()), id: \.element) { index, connector in
        Button {
          open(connector)
        } label: {
          ConnectorRow(connector: connector, wide: width >= Self.wide, wave: index)
        }
        .buttonStyle(HoverRowStyle())
        .cardHairline(index > 0)
      }
    }
    .boardCard()
    .onGeometryChange(for: CGFloat.self, of: \.size.width) { width = $0 }
    .accessibilityElement(children: .contain)
    .accessibilityLabel(title ?? "Connectors")
  }
}

private struct ConnectorRow: View {
  @Environment(AppModel.self) private var app
  let connector: Connector
  let wide: Bool
  let wave: Int

  var body: some View {
    let read = app.read(connector)

    HStack(spacing: Space.md) {
      ConnectorMark(connector: connector)

      VStack(alignment: .leading, spacing: 3) {
        Text(connector.name).font(.desk(.body, weight: .medium)).foregroundStyle(Palette.text)
        line(read).font(.desk(.note)).foregroundStyle(Palette.muted).lineLimit(1)
      }
      .frame(maxWidth: .infinity, alignment: .leading)

      if let settings = read.value {
        if settings.connection.state == .off { setUp } else { state(settings.connection) }
      }
    }
    .padding(.horizontal, SettingsCard.sides)
    .padding(.vertical, Space.sm)
    .frame(minHeight: 76)
    .contentShape(.rect)
  }

  @ViewBuilder private func line(_ read: Cached<Connector.Settings>) -> some View {
    if let settings = read.value {
      Text(connector.line(settings))
    } else if let problem = read.problem {
      Text(problem)
    } else {
      Text(connector.pitch).ghost(wave, label: "Loading \(connector.name)")
    }
  }

  @ViewBuilder private func state(_ connection: Connection) -> some View {
    if wide, !connector.places.isEmpty {
      Text("Used in \(connector.places.joined(separator: ", "))")
        .font(.desk(.note)).foregroundStyle(Palette.dim).lineLimit(1)
        .frame(width: 290, alignment: .leading)
    }

    ConnectorStatus(connection: connection).frame(width: wide ? 170 : nil, alignment: .trailing)

    Image(systemName: "chevron.right").font(.system(size: 12, weight: .semibold)).foregroundStyle(Palette.dim)
      .accessibilityHidden(true)
  }

  private var setUp: some View {
    Text("Set up").font(.desk(.body, weight: .medium)).foregroundStyle(Palette.text)
      .padding(.horizontal, 18)
      .frame(height: ControlHeight.regular)
      .boardCapsule(prominent: false, pressed: false)
  }
}

struct ConnectorProblems: View {
  @Environment(AppModel.self) private var app
  let connectors: [Connector]
  let open: (Connector) -> Void

  var body: some View {
    ForEach(app.problems(connectors)) { connector in
      Section { ConnectorNotice(problem: app.read(connector).value?.problem ?? "") { open(connector) } }.settingsBare()
    }
  }
}
