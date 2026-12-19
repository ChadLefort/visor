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
    .frame(maxWidth: PageColumn.width, maxHeight: .infinity, alignment: .top)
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
    let hostChoices: [(value: String?, name: String)] = [(nil, "All hosts")] + hosts.map { ($0.id, $0.name) }

    HStack(spacing: Space.xs) {
      HStack(spacing: Space.xs) {
        Image(systemName: "magnifyingglass").font(.system(size: 12.5)).foregroundStyle(Palette.dim)
          .accessibilityHidden(true)
        TextField(
          hosts.isEmpty ? "Filter containers, images, ports…" : "Filter containers, hosts, images, ports…",
          text: $narrowing.query
        )
        .textFieldStyle(.plain)
        .font(.system(size: 13.5))
        .verbatimInput()

        if !narrowing.query.isEmpty {
          Button("Clear", systemImage: "xmark.circle.fill") { narrowing.query = "" }
            .labelStyle(.iconOnly).buttonStyle(.plain).foregroundStyle(Palette.dim)
        }
      }
      .frame(maxWidth: 340)
      .searchGlass()

      if unhealthy + updatable + stopped > 0 {
        chip(.all, label: "All (\(items.count))")
        if unhealthy > 0 { chip(.unhealthy, label: "Unhealthy (\(unhealthy))", danger: true) }
        if updatable > 0 { chip(.updatable, label: "Updates (\(updatable))") }
        if stopped > 0 { chip(.stopped, label: "Stopped (\(stopped))") }
      }

      Spacer(minLength: 0)

      if hosts.count > 1 {
        BoardPicker(title: "Host", selection: $narrowing.hostId, choices: hostChoices)
      }
    }
  }

  private func chip(_ choice: ContainerFilter, label: String, danger: Bool = false) -> some View {
    let active = narrowing.filter == choice

    return Button(label) {
      narrowing.filter = active && choice != .all ? .all : choice
    }
    .buttonStyle(.plain)
    .font(.system(size: 13, weight: .medium))
    .foregroundStyle(danger ? Palette.red : active ? Palette.text : Palette.muted)
    .boardChip(open: active)
  }
}

struct ContainersTable: View {
  private static let cell: CGFloat = 36
  private static let row: CGFloat = 44
  private static let head: CGFloat = 32

  let items: [ContainerItem]
  let showsHost: Bool
  let inspect: (ContainerItem) -> Void
  let openHost: (String) -> Void
  @State private var selected: ContainerItem.ID?
  @State private var order = [ContainerOrder(key: .cpu, order: .reverse)]

  static func height(rows: Int) -> CGFloat { head + CGFloat(max(rows, 2)) * row }

  var body: some View {
    let shown = items.sorted(using: order)
    let busiest = max(1, shown.map(\.cpu).max() ?? 1)

    Table(shown, selection: $selected, sortOrder: $order) {
      TableColumn("Name", sortUsing: ContainerOrder(key: .name)) { item in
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
      .width(min: 110, ideal: 130)

      if showsHost {
        TableColumn("Host", sortUsing: ContainerOrder(key: .host)) { item in
          Text(item.systemName).foregroundStyle(Palette.muted)
        }
        .width(76)
      }

      TableColumn("Status", sortUsing: ContainerOrder(key: .uptime, order: .reverse)) { item in
        Text(item.status ?? "").foregroundStyle(item.health == .unhealthy ? Palette.red : Palette.muted)
          .help(item.status ?? "")
      }
      .width(150)

      TableColumn("Image") { item in
        Text(item.image.map(ServerText.shortImage) ?? "")
          .font(.mono(12.5))
          .foregroundStyle(Palette.dim)
          .truncationMode(.middle)
          .help(item.image ?? "")
      }
      .width(min: 80, ideal: 80)

      TableColumn("Ports") { item in
        Text(item.ports ?? "–").foregroundStyle(Palette.dim).monospacedDigit().help(item.ports ?? "")
      }
      .width(56)

      TableColumn("CPU", sortUsing: ContainerOrder(key: .cpu, order: .reverse)) { item in
        HStack(spacing: Space.xs) {
          Capsule().fill(Palette.borderSubtle)
            .overlay(alignment: .leading) {
              Capsule().fill(ServerState.seriesFirst).frame(width: 48 * min(1, max(0.04, item.cpu / busiest)))
            }
            .frame(width: 48, height: 6)
          number(ServerText.containerCPU(item.cpu)).frame(maxWidth: .infinity, alignment: .trailing)
        }
      }
      .width(90)

      TableColumn("Memory", sortUsing: ContainerOrder(key: .memory, order: .reverse)) { item in
        number(ServerText.bytes(item.memory)).frame(maxWidth: .infinity, alignment: .trailing)
      }
      .width(66)

      TableColumn("Network", sortUsing: ContainerOrder(key: .network, order: .reverse)) { item in
        number("↓ \(ServerText.rate(item.recv))  ↑ \(ServerText.rate(item.sent))")
          .frame(maxWidth: .infinity, alignment: .trailing)
      }
      .width(156)

    }
    .font(.system(size: 13))
    .lineLimit(1)
    .tableStyle(.inset(alternatesRowBackgrounds: false))
    .scrollContentBackground(.hidden)
    .contextMenu(forSelectionType: ContainerItem.ID.self) { ids in
      if let item = shown.first(where: { ids.contains($0.id) }) {
        Button("Inspect", systemImage: "info.circle") { inspect(item) }
        if showsHost { Button("Open \(item.systemName)", systemImage: "server.rack") { openHost(item.systemId) } }
        Divider()
        Button("Copy Name", systemImage: "doc.on.doc") { Clipboard.copy(item.name) }
        if let image = item.image { Button("Copy Image", systemImage: "doc.on.doc") { Clipboard.copy(image) } }
      }
    } primaryAction: { ids in
      if let item = shown.first(where: { ids.contains($0.id) }) { inspect(item) }
    }
    .overlay {
      if shown.isEmpty { Text("No matching containers.").font(.system(size: 13)).foregroundStyle(Palette.dim) }
    }
  }

  private func number(_ text: String) -> some View {
    Text(text).foregroundStyle(Palette.text).monospacedDigit()
  }
}

private struct ContainerOrder: SortComparator {
  enum Key { case name, host, cpu, memory, network, uptime }

  let key: Key
  var order = SortOrder.forward

  func compare(_ a: ContainerItem, _ b: ContainerItem) -> ComparisonResult {
    let result =
      switch key {
      case .name: a.name.localizedStandardCompare(b.name)
      case .host: a.systemName.localizedStandardCompare(b.systemName)
      case .cpu: Self.compare(a.cpu, b.cpu)
      case .memory: Self.compare(a.memory, b.memory)
      case .network: Self.compare(a.recv + a.sent, b.recv + b.sent)
      case .uptime: Self.compare(ServerText.statusUptimeSeconds(a.status), ServerText.statusUptimeSeconds(b.status))
      }

    guard order == .reverse else { return result }

    return switch result {
    case .orderedAscending: .orderedDescending
    case .orderedDescending: .orderedAscending
    case .orderedSame: .orderedSame
    }
  }

  private static func compare(_ a: Double, _ b: Double) -> ComparisonResult {
    a < b ? .orderedAscending : a > b ? .orderedDescending : .orderedSame
  }
}

extension View {
  func containerInspector(_ item: Binding<ContainerItem?>) -> some View { modifier(ContainerDrawer(item: item)) }
}

private struct ContainerDrawer: ViewModifier {
  @Environment(DrawerWidths.self) private var drawers
  @Binding var item: ContainerItem?

  func body(content: Content) -> some View {
    content
      .inspector(isPresented: Binding(get: { item != nil }, set: { if !$0 { item = nil } })) {
        if let item {
          NavigationStack {
            ContainerDetailView(
              systemId: item.systemId, systemName: item.systemName, ref: item.ref, containerId: item.containerId,
              name: item.name
            )
            .routes()
            .toolbar {
              ToolbarItem(placement: .primaryAction) {
                Button("Close", systemImage: "xmark") { self.item = nil }
                  .buttonStyle(ToolbarButtonStyle(iconOnly: true))
                  .help("Close the container (Esc)")
              }
              .sharedBackgroundVisibility(.hidden)
            }
          }
          .id(item.id)
          .detailsDrawer(drawers.details)
          .onExitCommand { self.item = nil }
          .failureAlert()
        }
      }
  }
}
