import SwiftUI
import VisorKit

struct ContainerTable: View {
  let fleet: ContainersOverview
  let retry: () async -> Void
  let inspect: (ContainerItem) -> Void
  let openHost: (String) -> Void
  @State private var narrowing = ContainerNarrowing()

  var body: some View {
    let items = fleet.containers.map(ContainerItem.init(fleet:))
    let shown = narrowing.apply(items)

    VStack(alignment: .leading, spacing: Space.md) {
      if let error = fleet.error { StaleReadings(error: error, retry: retry).padding(Space.md).boardCard() }

      ServerPanel(title: "Containers", note: note(items)) {
        ContainerControls(narrowing: $narrowing, items: items, hosts: fleet.hosts)
        ContainersTable(items: shown, showsHost: true, inspect: inspect, openHost: openHost)
          .frame(maxHeight: ContainersTable.height(rows: shown.count))
      }
    }
    .frame(maxWidth: DesktopLayout.shared.pageWide, maxHeight: .infinity, alignment: .top)
    .padding(.horizontal, Space.pageMargin)
    .padding(.top, Space.pageTop)
    .padding(.bottom, Space.pageBottom)
    .frame(maxWidth: .infinity)
  }

  private func note(_ items: [ContainerItem]) -> String {
    let updates = items.count(where: \.updatable)
    let count = "\(items.count) containers"

    return updates == 0 ? count : "\(count) · \(updates) \(updates == 1 ? "update" : "updates")"
  }
}

struct ContainersGhost: View {
  var body: some View {
    VStack(alignment: .leading, spacing: Space.md) {
      Text("5 systems from Beszel · updated a minute ago").font(.system(size: 12)).ghost(0)

      VStack(spacing: 0) {
        ForEach(0..<8, id: \.self) { index in
          HStack(spacing: Space.md) {
            HStack(spacing: Space.xs) {
              Circle().fill(Palette.border).frame(width: 8, height: 8)
              Text(GhostSamples.line(index).prefix(16 + index % 3 * 4))
            }
            .frame(width: 220, alignment: .leading)
            Text("media-server").frame(width: 110, alignment: .leading)
            Text("1.0%").frame(width: 70, alignment: .leading)
            Text("128 MB").frame(width: 90, alignment: .leading)
            Spacer(minLength: 0)
          }
          .font(.system(size: 13))
          .lineLimit(1)
          .ghostRow(index + 1, label: "Loading the containers")
          .padding(.horizontal, Space.sm)
          .frame(height: 30)
        }
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .padding(.horizontal, Space.pageMargin)
    .padding(.top, Space.pageTop)
  }
}

struct ContainerControls: View {
  @Binding var narrowing: ContainerNarrowing
  let items: [ContainerItem]
  var hosts: [ContainerSystemRef] = []

  var body: some View {
    let unhealthy = items.count { $0.health == .unhealthy }
    let updatable = items.count(where: \.updatable)
    let stopped = items.count { ServerText.isContainerStopped($0.status) }

    VStack(alignment: .leading, spacing: Space.sm) {
      ViewThatFits(in: .horizontal) {
        HStack(spacing: Space.xs) {
          search
          filterChips(unhealthy: unhealthy, updatable: updatable, stopped: stopped)
          Spacer(minLength: Space.md)
          sortPicker
        }

        VStack(alignment: .leading, spacing: Space.xs) {
          HStack(spacing: Space.xs) {
            search
            Spacer(minLength: Space.xs)
            sortPicker
          }

          if unhealthy + updatable + stopped > 0 {
            ScrollView(.horizontal) {
              HStack(spacing: Space.xs) {
                filterChips(unhealthy: unhealthy, updatable: updatable, stopped: stopped)
              }
            }
            .scrollIndicators(.hidden)
            .scrollEdgeFades(.horizontal)
          }
        }
      }

      if hosts.count > 1 {
        ScrollView(.horizontal) {
          HStack(spacing: Space.xs) {
            hostChip(nil, name: "All hosts")
            ForEach(hosts, id: \.id) { hostChip($0.id, name: $0.name) }
          }
        }
        .scrollIndicators(.hidden)
        .scrollEdgeFades(.horizontal)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Filter by host")
      }
    }
  }

  private var sortPicker: some View {
    DeskSegments(label: "Sort by", selection: $narrowing.sort, choices: ContainerSort.allCases.map { ($0, $0.title) })
  }

  @ViewBuilder
  private func filterChips(unhealthy: Int, updatable: Int, stopped: Int) -> some View {
    if unhealthy + updatable + stopped > 0 {
      chip(.all, label: "All (\(items.count))")
      if unhealthy > 0 { chip(.unhealthy, label: "Unhealthy (\(unhealthy))", danger: true) }
      if updatable > 0 { chip(.updatable, label: "Updates (\(updatable))") }
      if stopped > 0 { chip(.stopped, label: "Stopped (\(stopped))") }
    }
  }

  private var search: some View {
    DeskSearchField(
      prompt: hosts.isEmpty ? "Filter containers, images, ports…" : "Filter containers, hosts, images, ports…",
      text: $narrowing.query, width: nil
    )
    .verbatimInput()
    .environment(\.toolbarItemSpaced, true)
    .frame(maxWidth: 340)
  }

  private func hostChip(_ id: String?, name: String) -> some View {
    let active = narrowing.hostId == id

    return Button(name) { narrowing.hostId = active ? nil : id }
      .buttonStyle(.plain)
      .containerChip(on: active)
      .accessibilityAddTraits(active ? .isSelected : [])
  }

  private func chip(_ choice: ContainerFilter, label: String, danger: Bool = false) -> some View {
    let active = narrowing.filter == choice

    return Button(label) {
      narrowing.filter = active && choice != .all ? .all : choice
    }
    .buttonStyle(.plain)
    .containerChip(on: active, tint: danger ? Palette.red : Palette.accent)
    .accessibilityAddTraits(active ? .isSelected : [])
  }
}

extension View {
  fileprivate func containerChip(on: Bool, tint: Color = Palette.accent) -> some View {
    font(.system(size: 13, weight: .medium))
      .foregroundStyle(on ? tint : Palette.muted)
      .padding(.horizontal, Space.sm)
      .frame(minHeight: 28)
      .background(on ? tint.opacity(0.12) : .clear, in: .capsule)
      .overlay { Capsule().strokeBorder(on ? tint.opacity(0.35) : .clear) }
      .contentShape(.capsule)
      .fixedSize()
  }
}

struct ContainersTable: View {
  private static let cell: CGFloat = 36
  private static let row: CGFloat = 44
  private static let head: CGFloat = 32
  private static let portsRoom: CGFloat = 1000
  private static let rebuildStep: CGFloat = 80

  let items: [ContainerItem]
  let showsHost: Bool
  let inspect: (ContainerItem) -> Void
  let openHost: (String) -> Void
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var selected: ContainerItem.ID?
  @State private var width: CGFloat = 0

  static func height(rows: Int) -> CGFloat { head + CGFloat(max(rows, 2)) * row }

  var body: some View {
    let busiest = max(1, items.map(\.cpu).max() ?? 1)
    let roomy = width >= Self.portsRoom

    Table(items, selection: $selected) {
      TableColumn("Name") { item in
        HStack(spacing: Space.xs) {
          Circle().fill(ServerState.healthColor(item.health)).frame(width: 8, height: 8)
            .accessibilityLabel(ServerText.containerHealth(item.health))
          Text(item.name).font(.mono(12.5)).foregroundStyle(Palette.text)

          if item.updatable {
            Image(systemName: "arrow.up.circle.fill").foregroundStyle(Palette.teal)
              .help("Image update available")
              .accessibilityLabel("Image update available")
          }
        }
        .frame(minHeight: Self.cell)
      }
      .width(min: 80, ideal: 86)

      if showsHost {
        TableColumn("Host") { item in
          Text(item.systemName).foregroundStyle(Palette.muted)
        }
        .width(76)
      }

      TableColumn("Status") { item in
        Text(item.status ?? "").foregroundStyle(item.health == .unhealthy ? Palette.red : Palette.muted)
          .help(item.status ?? "")
      }
      .width(roomy ? 150 : 128)

      TableColumn("Image") { item in
        Text(item.image.map(ServerText.shortImage) ?? "")
          .font(.mono(12.5))
          .foregroundStyle(Palette.dim)
          .truncationMode(.middle)
          .help(item.image ?? "")
      }
      .width(min: 80, ideal: 96)

      if roomy {
        TableColumn("Ports") { item in
          Text(item.ports ?? "–").foregroundStyle(Palette.dim).monospacedDigit().help(item.ports ?? "")
        }
        .width(56)
      }

      TableColumn("CPU") { item in
        HStack(spacing: Space.xs) {
          SegmentedBar(fraction: item.cpu / busiest, tint: ServerState.seriesFirst).frame(maxWidth: 77)
            .accessibilityHidden(true)
          number(ServerText.containerCPU(item.cpu)).fixedSize()
        }
      }
      .width(roomy ? 125 : 85)

      TableColumn("Memory") { item in
        number(ServerText.bytes(item.memory)).frame(maxWidth: .infinity, alignment: .trailing)
      }
      .width(66)

      TableColumn("Network") { item in
        number("↓ \(ServerText.rate(item.recv))  ↑ \(ServerText.rate(item.sent))")
          .frame(maxWidth: .infinity, alignment: .trailing)
      }
      .width(roomy ? 156 : 160)
    }
    // oxlint-disable-next-line visor/comments -- NSTableView grows columns to fill when made but never shrinks them back
    .id(Int(width / Self.rebuildStep))
    .font(.system(size: 13))
    .lineLimit(1)
    .tableStyle(.inset(alternatesRowBackgrounds: false))
    .scrollContentBackground(.hidden)
    .scrollEdgeFades()
    .onGeometryChange(for: CGFloat.self) {
      $0.size.width
    } action: {
      width = $0
    }
    .contextMenu(forSelectionType: ContainerItem.ID.self) { ids in
      if let item = items.first(where: { ids.contains($0.id) }) {
        Button("Inspect", systemImage: "info.circle") { inspect(item) }
        if showsHost { Button("Open \(item.systemName)", systemImage: "server.rack") { openHost(item.systemId) } }
        Divider()
        Button("Copy Name", systemImage: "doc.on.doc") { Clipboard.copy(item.name) }
        if let image = item.image { Button("Copy Image", systemImage: "doc.on.doc") { Clipboard.copy(image) } }
      }
    } primaryAction: { ids in
      if let item = items.first(where: { ids.contains($0.id) }) { inspect(item) }
    }
    .overlay {
      if items.isEmpty { Text("No matching containers.").font(.system(size: 13)).foregroundStyle(Palette.dim) }
    }
  }

  private func number(_ text: String) -> some View {
    Text(text).foregroundStyle(Palette.text).monospacedDigit()
  }
}

extension View {
  func containerInspector(_ item: Binding<ContainerItem?>) -> some View { modifier(ContainerDrawer(item: item)) }
}

private struct ContainerDrawer: ViewModifier {
  private static let sheet = CGSize(width: 520, height: 560)

  @Environment(DrawerWidths.self) private var drawers
  @Environment(\.paneModel) private var pane
  @Binding var item: ContainerItem?

  // oxlint-disable-next-line visor/comments -- AppKit throws on an inspector's toolbar separator from a nested hosting view
  /// A pane is a hosting view of its own, and an inspector on its stack's first page asks the window's toolbar for a
  /// tracking separator, which AppKit refuses with an exception. A pane shows the container in a sheet instead.
  func body(content: Content) -> some View {
    let shown = Binding(get: { item != nil }, set: { if !$0 { item = nil } })

    if pane == nil {
      content.inspector(isPresented: shown) {
        if let item {
          detail(item)
            .detailsDrawer(drawers.details)
            .inspectorSurface()
            .onExitCommand { self.item = nil }
            .failureAlert()
        }
      }
    } else {
      content.sheet(isPresented: shown) {
        if let item {
          detail(item)
            .frame(minWidth: Self.sheet.width, minHeight: Self.sheet.height)
            .onExitCommand { self.item = nil }
            .failureAlert()
        }
      }
    }
  }

  private func detail(_ item: ContainerItem) -> some View {
    NavigationStack {
      ContainerDetailView(
        systemId: item.systemId, systemName: item.systemName, ref: item.ref, containerId: item.containerId,
        name: item.name
      )
      .routes()
      .pageTools {
        PageTool {
          Button("Close", systemImage: "xmark") { self.item = nil }
            .buttonStyle(ToolbarButtonStyle(iconOnly: true))
            .hint("Close container", keys: KeyChord.plain("Escape").macLabel)
        }
      }
    }
    .id(item.id)
  }
}
