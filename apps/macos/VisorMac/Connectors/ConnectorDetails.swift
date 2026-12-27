import SwiftUI
import VisorKit

struct ConnectorDetails: View {
  let connector: Connector
  let settings: Connector.Settings
  let change: () -> Void

  var body: some View {
    if !connector.places.isEmpty {
      WrappingRow(spacing: Space.xs) {
        Text("Used in").foregroundStyle(Palette.dim).frame(height: 24)

        ForEach(connector.places, id: \.self) { place in
          Text(place).font(.desk(.caption)).foregroundStyle(Palette.muted)
            .padding(.horizontal, 10).frame(height: 24)
            .overlay { Capsule().strokeBorder(Palette.border) }
        }
      }
      .accessibilityElement(children: .combine)
    }

    ConnectorPart("Connection") {
      Grid(alignment: .topLeading, horizontalSpacing: Space.lg, verticalSpacing: Space.sm) {
        if !settings.facts.isEmpty { fact("Now", settings.facts.joined(separator: " · ")) }

        ForEach(connector.fields) { fact(connector.words($0).title, $0.shown(settings)) }
      }
    } accessory: {
      Button("Change", action: change).buttonStyle(BoardButtonStyle(small: true))
    }
  }

  private func fact(_ name: String, _ value: String) -> some View {
    GridRow {
      Text(name).foregroundStyle(Palette.dim).frame(minWidth: 130, alignment: .leading)
      Text(value).foregroundStyle(Palette.text).textSelection(.enabled)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
  }
}

struct ConnectorPart<Content: View, Accessory: View>: View {
  let title: String
  let content: Content
  let accessory: Accessory

  init(
    _ title: String, @ViewBuilder content: () -> Content, @ViewBuilder accessory: () -> Accessory = { EmptyView() }
  ) {
    self.title = title
    self.content = content()
    self.accessory = accessory()
  }

  var body: some View {
    VStack(alignment: .leading, spacing: Space.md) {
      Rectangle().fill(Palette.borderSubtle).frame(height: 1)

      HStack {
        Text(title).font(.desk(.row, weight: .semibold)).foregroundStyle(Palette.text)
          .accessibilityAddTraits(.isHeader)
        Spacer(minLength: Space.md)
        accessory
      }

      content
    }
  }
}
