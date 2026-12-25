import SwiftUI
import VisorKit

struct ServersView: View {
  var body: some View { ServersBoard(opening: nil) }
}

struct ServerDetailView: View {
  let id: String
  let name: String

  var body: some View { ServersBoard(opening: id) }
}

enum ServersMode: String, CaseIterable {
  case systems, containers, vms

  var title: String {
    switch self {
    case .systems: "Systems"
    case .containers: "Containers"
    case .vms: "VMs"
    }
  }
}

private struct ServersBoard: View {
  @Environment(AppModel.self) private var app
  @Environment(\.windowVisibility) private var window
  @State private var feed = ServersFeed()
  @AppStorage("serversMode") private var mode = ServersMode.systems
  @State private var chosen: String?
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var cursor: String?
  @State private var inspected: ContainerItem?
  @State private var detailRange = ServerRanges.all.first ?? "1h"
  @State private var covered = false

  init(opening: String?) {
    _chosen = State(initialValue: opening)
  }

  var body: some View {
    VStack(spacing: 0) {
      if mode != .systems || !covered {
        ServersHeader(
          mode: $mode, range: $feed.range, subtitle: feed.subtitle(mode, app),
          beszel: feed.beszel(app).flatMap(URL.init(string:)))
      }

      Group {
        switch mode {
        case .systems: systems
        case .containers: containers
        case .vms: VmsSection()
        }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
    .onAppear { if chosen != nil { mode = .systems } }
    .containerInspector($inspected)
    .pageTitle("Servers")
    .task(id: feed.range) { await feed.followSystems(app, in: window) }
    .onChange(of: feed.range) { detailRange = feed.range }
    .task(id: mode) { if mode == .containers { await feed.followFleet(app, in: window) } }
  }

  @ViewBuilder private var systems: some View {
    if let overview = feed.overview(app) {
      if overview.systems.isEmpty {
        NoSystems(overview: overview)
      } else {
        GeometryReader { space in
          let width = space.size.width
          let shown = overview.systems.first { $0.id == chosen }
          let picked = Binding(get: { shown?.id }, set: { chosen = $0 })
          let beside = width >= SystemsGrid.least + ServersLook.side * 2 + ServerPane.least

          HStack(spacing: 0) {
            if shown == nil || beside {
              SystemsGrid(overview: overview, feed: feed, beside: beside, chosen: picked, cursor: $cursor)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .clipped()
                .focusSection()
            }

            if let shown {
              ServerPane(
                id: shown.id, name: shown.name, range: followedRange(), covers: !beside, inspect: { inspected = $0 }
              ) {
                picked.wrappedValue = nil
              }
              .id(shown.id)
              .focusSection()
              .padding(.leading, beside ? 0 : ServersLook.side)
              .frame(width: beside ? Self.detailWidth(in: width) : width, alignment: .leading)
              .clipped()
              .transition(DeskMotion.slide(from: .trailing))
            }
          }
          .animation(DeskMotion.panel(), value: shown?.id)
          .onExitCommand { picked.wrappedValue = nil }
          .onChange(of: shown != nil && !beside, initial: true) { covered = $1 }
        }
      }
    } else if feed.systems(app).problem != nil {
      ResourceStatus(resource: feed.systems(app), failure: "Can't read the servers")
    } else {
      SystemsGhost(overview: nil, range: feed.range)
    }
  }

  private func followedRange() -> Binding<String> {
    Binding(
      get: { detailRange },
      set: { range in
        detailRange = range
        if ServerRanges.overview.contains(range) { feed.range = range }
      })
  }

  private static func detailWidth(in width: CGFloat) -> CGFloat {
    min(max(ServerPane.least, width * 0.58), width - SystemsGrid.least - ServersLook.side * 2)
  }

  @ViewBuilder private var containers: some View {
    if let fleet = feed.fleet(app).value {
      if fleet.containers.isEmpty {
        NoContainers(fleet: fleet)
      } else {
        ContainerTable(
          fleet: fleet, retry: { await feed.loadFleet(app) }, inspect: { inspected = $0 },
          openHost: { host in
            chosen = host
            mode = .systems
          }
        )
      }
    } else if feed.fleet(app).loading {
      FleetGhost()
    } else {
      ResourceStatus(resource: feed.fleet(app), failure: "Can't read the containers", ghosted: true)
    }
  }
}

private struct ServersHeader: View {
  @Environment(\.openURL) private var openURL
  @Binding var mode: ServersMode
  @Binding var range: String
  let subtitle: String?
  let beszel: URL?

  var body: some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: Space.md) {
        heading
        Spacer(minLength: Space.md)
        controls(compact: false)
      }

      VStack(alignment: .leading, spacing: Space.sm) {
        heading
        controls(compact: false)
      }
      .frame(maxWidth: .infinity, alignment: .leading)

      VStack(alignment: .leading, spacing: Space.sm) {
        heading
        controls(compact: true)
      }
      .frame(maxWidth: .infinity, alignment: .leading)

      VStack(alignment: .leading, spacing: Space.sm) {
        heading
        controls(compact: true, listsViews: true)
      }
      .frame(minWidth: 0, maxWidth: .infinity, alignment: .leading)
    }
    .frame(maxWidth: ServersLook.widest)
    .padding(.horizontal, ServersLook.side)
    .padding(.top, Space.pageTop)
  }

  private var heading: some View {
    VStack(alignment: .leading, spacing: Space.xxs) {
      Text("Servers").font(.system(size: 22, weight: .bold)).foregroundStyle(Palette.text)
        .accessibilityAddTraits(.isHeader)

      Text(subtitle ?? " ").font(.system(size: 14)).foregroundStyle(Palette.muted)
    }
    .lineLimit(1)
  }

  private func controls(compact: Bool, listsViews: Bool = false) -> some View {
    let views = ServersMode.allCases.map { ($0, $0.title) }

    return HStack(spacing: Space.sm) {
      if listsViews {
        BoardPicker(title: "View", inBar: true, selection: $mode, choices: views)
      } else {
        DeskSegments(label: "View", selection: $mode, choices: views)
      }

      if mode == .systems {
        let choices = ServerRanges.overview.map { ($0, ServerRanges.label($0)) }

        Group {
          if compact {
            BoardPicker(title: "Chart range", inBar: true, selection: $range, choices: choices)
          } else {
            DeskSegments(label: "Chart range", selection: $range, choices: choices)
          }
        }
        .help("The span the cards' charts cover")
      }

      if mode != .vms, let url = beszel {
        Button {
          openURL(url)
        } label: {
          Label {
            HStack(spacing: Space.xxs) {
              Text("Open Beszel")
              Image(systemName: "arrow.up.right").font(.system(size: 11, weight: .semibold))
            }
          } icon: {
            Image("Brand-Beszel").resizable().scaledToFit().frame(width: 15, height: 15)
          }
        }
        .buttonStyle(ToolbarButtonStyle(iconOnly: compact))
        .help("Open Beszel in the browser")
      }
    }
    .environment(\.toolbarItemSpaced, true)
    .fixedSize()
  }
}

extension ServersFeed {
  fileprivate func subtitle(_ mode: ServersMode, _ app: AppModel) -> String? {
    switch mode {
    case .systems: overview(app).map { ServersReadLine($0).line }
    case .containers: fleet(app).value.map { ServersReadLine($0).line }
    case .vms: app.queries[VmsService.list].value.map { VmsSection.note($0) }
    }
  }
}

struct ServersGhost: View {
  @Environment(AppModel.self) private var app
  @AppStorage("serversMode") private var mode = ServersMode.systems
  @State private var feed = ServersFeed()
  var shown: ServersMode?

  var body: some View {
    let mode = shown ?? mode

    VStack(spacing: 0) {
      ServersHeader(
        mode: .constant(mode), range: .constant(feed.range), subtitle: feed.subtitle(mode, app),
        beszel: feed.beszel(app).flatMap(URL.init(string:)))

      Group {
        switch mode {
        case .systems:
          SystemsGhost(overview: feed.overview(app), range: feed.range)
        case .containers: FleetGhost()
        case .vms: VmsGhost()
        }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
  }
}

private struct SystemsGhost: View {
  let overview: ServersOverview?
  let range: String

  var body: some View {
    let known = overview?.systems ?? []
    let systems = known.isEmpty ? GhostSamples.systems : known

    ScrollView {
      VStack(spacing: Space.md) {
        ForEach(overview?.notices ?? []) { _ in
          RoundedRectangle(cornerRadius: Space.rowRadius).fill(Palette.yellow.opacity(0.08)).frame(height: 53)
        }

        LazyVGrid(columns: SystemsGrid.columns, alignment: .leading, spacing: SystemsGrid.gap) {
          ForEach(Array(systems.enumerated()), id: \.offset) { index, system in
            ServerCardRow(system: system, range: range).ghostRow(index, label: "Loading servers")
              .padding(.vertical, 18)
              .padding(.horizontal, Space.lg)
              .boardCard()
          }
        }
      }
      .frame(maxWidth: ServersLook.widest)
      .padding(ServersLook.side)
      .frame(maxWidth: .infinity)
    }
    .scrollEdgeFades()
  }
}

private struct FleetGhost: View {
  var body: some View {
    ContainersGhost(label: "Loading the containers") {
      ContainerControls(narrowing: .constant(ContainerNarrowing()), items: []).disabled(true)
    }
  }
}

enum ServersLook {
  static let widest: CGFloat = 1520
  static let side = Space.lg
}

private struct SystemsGrid: View {
  static let least: CGFloat = 320
  static let gap = Space.md
  static let radius = CardLook.radius
  static let columns = [GridItem(.adaptive(minimum: least), spacing: gap, alignment: .top)]

  @Environment(AppModel.self) private var app
  @Environment(VimFocus.self) private var vimFocus
  @Environment(\.openURL) private var openURL
  @Environment(\.vimArea) private var area
  let overview: ServersOverview
  @Bindable var feed: ServersFeed
  let beside: Bool
  @Binding var chosen: String?
  @Binding var cursor: String?
  @State private var width: CGFloat = 0

  var body: some View {
    ScrollViewReader { scroll in
      ScrollView {
        VStack(alignment: .leading, spacing: Space.md) {
          if let error = overview.error {
            StaleReadings(error: error) { await feed.loadSystems(app) }.padding(Space.md).panel()
          }

          ForEach(overview.notices ?? []) { notice in
            Button {
              chosen = notice.system
            } label: {
              HStack(spacing: Space.sm) {
                Label(notice.text, systemImage: "exclamationmark.triangle")
                  .labelStyle(TintedIconLabel(tint: Palette.yellow))
                  .foregroundStyle(Palette.text)

                Text("Open \(notice.name)").foregroundStyle(Palette.accent)
              }
              .font(.system(size: 14))
              .padding(.horizontal, Space.md)
              .padding(.vertical, Space.sm)
              .frame(maxWidth: .infinity, minHeight: 53, alignment: .leading)
              .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .background(Palette.yellow.opacity(0.08), in: .rect(cornerRadius: Space.rowRadius))
            .overlay { RoundedRectangle(cornerRadius: Space.rowRadius).strokeBorder(Palette.yellow.opacity(0.35)) }
          }

          LazyVGrid(columns: Self.columns, alignment: .leading, spacing: Self.gap) {
            ForEach(overview.systems) { system in card(system) }
          }
          .frame(maxWidth: .infinity, alignment: .leading)
          .onGeometryChange(for: CGFloat.self) {
            $0.size.width
          } action: {
            width = $0
          }
        }
        .frame(maxWidth: ServersLook.widest)
        .padding(.horizontal, ServersLook.side)
        .padding(.top, Space.pageTop)
        .padding(.bottom, Space.pageBottom)
        .frame(maxWidth: .infinity)
      }
      .scrollEdgeFades()
      .ringRefreshable { await feed.loadSystems(app) }
      .stepsWithArrows { direction in
        guard let next = neighbour(direction) else { return }

        cursor = next
        if beside { chosen = next }
        withAnimation(.snappy) { scroll.scrollTo(next) }
      }
      .onKeyPress(.return) {
        guard let cursor, cursor != chosen else { return .ignored }

        chosen = cursor

        return .handled
      }
    }
  }

  private func card(_ system: ServersOverview.System) -> some View {
    let picked = system.id == chosen

    return Button {
      chosen = picked ? nil : system.id
    } label: {
      ServerCardRow(system: system, range: overview.range ?? feed.range)
        .padding(.vertical, 18)
        .padding(.horizontal, Space.lg)
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(.rect(cornerRadius: Self.radius))
    }
    .buttonStyle(HoverRowStyle(radius: Self.radius))
    .boardCard()
    .overlay {
      if picked || !beside && system.id == cursor {
        let vimRing = area.map { vimFocus.showsRing(in: $0) } ?? vimFocus.showsRing

        RoundedRectangle(cornerRadius: Self.radius)
          .strokeBorder(vimRing ? Palette.blue : Palette.accent, lineWidth: VimFocusRing.shared.width)
      }
    }
    .accessibilityAddTraits(picked ? .isSelected : [])
    .itemActions {
      Button(picked ? "Close details" : "Show details", systemImage: "sidebar.right") {
        chosen = picked ? nil : system.id
      }

      if let url = overview.url.flatMap({ URL(string: $0) }) {
        Button("Open Beszel", systemImage: "arrow.up.right.square") { openURL(url) }
      }

      Divider()
      Button("Copy name", systemImage: "doc.on.doc") { Clipboard.copy(system.name) }
    }
    .id(system.id)
  }

  private var across: Int { max(1, Int((width + Self.gap) / (Self.least + Self.gap))) }

  private func neighbour(_ direction: MoveCommandDirection) -> String? {
    let ids = overview.systems.map(\.id)

    guard let at = (chosen ?? cursor).flatMap({ ids.firstIndex(of: $0) }) else { return ids.first }

    let step =
      switch direction {
      case .up: -across
      case .down: across
      case .left: -1
      case .right: 1
      default: 0
      }

    return ids.indices.contains(at + step) ? ids[at + step] : nil
  }
}
