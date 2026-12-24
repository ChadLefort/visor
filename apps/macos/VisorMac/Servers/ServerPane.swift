import SwiftUI
import VisorKit

struct ServerPane: View {
  private static let chartLeast: CGFloat = 380
  static let least = chartLeast * 2 + Space.lg + ServersLook.side

  @Environment(AppModel.self) private var app
  @Environment(\.windowVisibility) private var window
  let id: String
  let name: String
  @Binding var range: String
  let covers: Bool
  let inspect: (ContainerItem) -> Void
  let close: () -> Void
  private var reading: Cached<ServerDetail> { app.queries[ServersService.server(id, range: range)] }
  @State private var width: CGFloat = 0

  var body: some View {
    #if DEBUG
      let _ = HitchMeter.body("ServerPane")
    #endif
    let across = width >= Self.chartLeast * 2 + Space.lg ? 2 : 1
    let rangeChoices = ServerRanges.all.map { ($0, ServerRanges.label($0)) }

    ScrollView {
      VStack(alignment: .leading, spacing: Space.lg) {
        VStack(alignment: .leading, spacing: Space.sm) {
          if covers {
            Button(action: close) {
              HStack(spacing: 6) {
                Image(systemName: "chevron.left").font(.system(size: 11, weight: .semibold))
                Text("Servers")
              }
              .font(.system(size: 14))
              .foregroundStyle(Palette.accent)
              .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .pointerStyle(.link)
            .hint("Back to Servers", keys: KeyChord.plain("Escape").macLabel)
          }

          HStack(spacing: Space.sm) {
            Text(reading.value?.system.name ?? name).font(.system(size: 22, weight: .semibold))
              .foregroundStyle(Palette.text).lineLimit(1)
              .accessibilityAddTraits(.isHeader)
            Spacer(minLength: Space.md)

            if width == 0 || width >= 560 {
              DeskSegments(label: "Range", selection: $range, choices: rangeChoices)
            } else {
              BoardPicker(title: "Range", inBar: true, selection: $range, choices: rangeChoices)
            }

            if !covers {
              Button("Close", systemImage: "xmark", action: close)
                .buttonStyle(ToolbarButtonStyle(iconOnly: true))
                .hint("Close details", keys: KeyChord.plain("Escape").macLabel)
            }
          }

          if let detail = reading.value {
            Group(sections: ServerStatusSection(system: detail.system)) { sections in
              ForEach(sections) { $0.content }
            }
          }
        }
        .padding(.bottom, Space.xs)

        if let detail = reading.value {
          if let problem = reading.problem { StaleReadings(error: problem, retry: load).padding(Space.md).boardCard() }

          NowCard(system: detail.system)
          SectionPanels(across: across) { ServerDetailCharts(detail: detail, range: range) }

          if !detail.containers.isEmpty { ServerContainers(detail: detail, inspect: inspect) }
        } else if reading.problem != nil {
          ResourceStatus(resource: reading, failure: "Can't read \(name)").frame(maxWidth: .infinity).padding(.top, 80)
        } else {
          SectionPanels(across: across) { ServerDetailGhost(name: name) }
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .onGeometryChange(for: CGFloat.self) {
        $0.size.width
      } action: {
        width = $0
      }
      .padding(.top, Space.pageTop)
      .padding(.bottom, Space.pageBottom)
      .padding(.trailing, ServersLook.side)
    }
    .scrollEdgeFades()
    .ringRefreshable { await load() }
    .task(id: range) { await reading.watch(seen: window.seen) }
  }

  private func load() async { await reading.refresh() }
}

private struct NowCard: View {
  private static let least: CGFloat = 240
  private static let gap = Space.xxl

  let system: ServersOverview.System
  @State private var width: CGFloat = 0

  var body: some View {
    let fit = max(1, Int((width + Self.gap) / (Self.least + Self.gap)))

    ServerPanel(title: "Now") {
      Group(subviews: ServerNowMeters(system: system)) { meters in
        let column = GridItem(.flexible(), spacing: Self.gap, alignment: .top)

        LazyVGrid(
          columns: Array(repeating: column, count: min(meters.count, fit)), alignment: .leading, spacing: Space.sm
        ) {
          meters
        }
      }
      .onGeometryChange(for: CGFloat.self) {
        $0.size.width
      } action: {
        width = $0
      }
    }
  }
}

private struct ServerContainers: View {
  let detail: ServerDetail
  let inspect: (ContainerItem) -> Void
  @State private var narrowing = ContainerNarrowing()

  var body: some View {
    let items = detail.containers.map {
      ContainerItem(systemId: detail.system.id, systemName: detail.system.name, container: $0)
    }
    let shown = narrowing.apply(items)

    ServerPanel(title: "Containers", note: "\(items.count) running") {
      ContainerControls(narrowing: $narrowing, items: items)
      ContainersTable(items: shown, showsHost: false, scrolls: false, inspect: inspect, openHost: { _ in })
        .frame(height: ContainersTable.height(rows: shown.count))
    }
  }
}

struct SectionPanels<Content: View>: View {
  let across: Int
  @ViewBuilder let content: Content

  var body: some View {
    Group(sections: content) { sections in
      let all = Array(sections)
      let rows = stride(from: 0, to: all.count, by: across).map { Array(all[$0..<min($0 + across, all.count)]) }

      Grid(alignment: .topLeading, horizontalSpacing: Space.lg, verticalSpacing: Space.lg) {
        ForEach(rows.indices, id: \.self) { index in
          GridRow {
            ForEach(rows[index]) { section in
              panel(section).gridCellColumns(rows[index].count == 1 ? across : 1)
            }
          }
        }
      }
    }
  }

  private func panel(_ section: SectionConfiguration) -> some View {
    ServerPanel(title: nil, fills: true) {
      if !section.header.isEmpty {
        section.header.font(ServerType.chartTitle).foregroundStyle(Palette.muted)
      }

      section.content
    }
  }
}

struct ServerPanel<Content: View>: View {
  let title: String?
  var note: String?
  var fills = false
  @ViewBuilder let content: Content

  var body: some View {
    VStack(alignment: .leading, spacing: Space.md) {
      if let title {
        HStack(alignment: .firstTextBaseline, spacing: Space.sm) {
          Text(title).font(ServerType.chartTitle).foregroundStyle(Palette.muted).accessibilityAddTraits(.isHeader)
          if let note { Text(note).font(ServerType.note).foregroundStyle(Palette.dim) }
        }
      }

      content
    }
    .padding(.horizontal, CardLook.side)
    .padding(.vertical, Space.lg)
    .frame(maxWidth: .infinity, maxHeight: fills ? .infinity : nil, alignment: .topLeading)
    .boardCard()
  }
}
