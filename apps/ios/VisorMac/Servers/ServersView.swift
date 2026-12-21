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

private struct ServersBoard: View {
  private enum Mode: String, CaseIterable {
    case systems, containers
  }

  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL
  @State private var feed = ServersFeed()
  @State private var mode = Mode.systems
  @State private var chosen: String?
  @State private var inspected: ContainerItem?
  @State private var detailRange = ServerRanges.all.first ?? "1h"
  @State private var detailShown = false
  @State private var width: CGFloat = 0

  init(opening: String?) {
    _chosen = State(initialValue: opening)
  }

  var body: some View {
    Group {
      switch mode {
      case .systems: systems
      case .containers: containers
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .onGeometryChange(for: CGFloat.self) {
      $0.size.width
    } action: {
      width = $0
    }
    .containerInspector($inspected)
    .pageTitle("Servers", subtitle: subtitle)
    .pageTools {
      PageGap(flexible: true)

      PageTool {
        DeskSegments(label: "View", selection: $mode, choices: Mode.allCases.map { ($0, $0.rawValue.capitalized) })
      }

      if mode == .systems && !detailShown {
        PageTool {
          let choices = ServerRanges.overview.map { ($0, ServerRanges.label($0)) }

          Group {
            if width >= Self.segmentsRoom {
              DeskSegments(label: "Chart range", selection: $feed.range, choices: choices)
            } else {
              BoardPicker(title: "Chart range", selection: $feed.range, choices: choices)
            }
          }
          .help("The span the cards' charts cover")
        }
      }

      if let url = feed.beszel(app).flatMap(URL.init(string:)) {
        PageTool {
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
          .buttonStyle(ToolbarButtonStyle())
          .help("Open Beszel in the browser")
        }
      }
    }
    .task(id: feed.range) { await feed.followSystems(app) }
    .onChange(of: feed.range) { detailRange = feed.range }
    .task(id: mode) { if mode == .containers { await feed.followFleet(app) } }
    #if DEBUG
      // oxlint-disable-next-line visor/comments -- -VisorShow is passed by the screenshot capture tooling
      // For screenshots: `-VisorShow containers` opens the Containers view.
      .onAppear { if DemoMode.panel == "containers" { mode = .containers } }
    #endif
  }

  private static let segmentsRoom: CGFloat = 1500

  private var subtitle: String? {
    switch mode {
    case .systems: feed.overview(app).map { ServersReadLine($0).line }
    case .containers: feed.fleet(app).value.map { ServersReadLine($0).line }
    }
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
          let beside = width >= SystemsGrid.least + Space.lg * 2 + ServerPane.least

          HStack(spacing: 0) {
            if shown == nil || beside {
              SystemsGrid(overview: overview, feed: feed, chosen: picked)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .clipped()
                .focusSection()
            }

            if let shown {
              ServerPane(id: shown.id, name: shown.name, range: followedRange(), inspect: { inspected = $0 }) {
                picked.wrappedValue = nil
              }
              .id(shown.id)
              .focusSection()
              .padding(.leading, beside ? 0 : PageColumn.side(in: width))
              .frame(width: beside ? Self.detailWidth(in: width) : width, alignment: .leading)
              .clipped()
              .transition(DeskMotion.slide(from: .trailing))
            }
          }
          .animation(DeskMotion.panel(), value: shown?.id)
          .onExitCommand { picked.wrappedValue = nil }
          .onChange(of: shown?.id, initial: true) { _, id in detailShown = id != nil }
        }
      }
    } else if feed.systems(app).problem != nil {
      ResourceStatus(resource: feed.systems(app), failure: "Can't read the servers")
    } else {
      ScrollView {
        LazyVGrid(columns: SystemsGrid.columns, alignment: .leading, spacing: SystemsGrid.gap) {
          ForEach(Array(GhostSamples.systems.enumerated()), id: \.offset) { index, system in
            ServerCardRow(system: system, range: feed.range).ghostRow(index, label: "Loading servers")
              .padding(.vertical, 18)
              .padding(.horizontal, Space.lg)
              .boardCard()
          }
        }
        .frame(maxWidth: SystemsGrid.widest)
        .padding(Space.lg)
        .frame(maxWidth: .infinity)
      }
      .scrollEdgeFades()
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
    min(max(ServerPane.least, width * 0.58), width - SystemsGrid.least - Space.lg * 2)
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
      ContainersGhost()
    } else {
      ResourceStatus(resource: feed.fleet(app), failure: "Can't read the containers", ghosted: true)
    }
  }
}

private struct SystemsGrid: View {
  static let least: CGFloat = 320
  static let gap = Space.md
  static let widest: CGFloat = 1520
  static let radius = CardLook.radius
  static let columns = [GridItem(.adaptive(minimum: least), spacing: gap, alignment: .top)]

  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL
  @Environment(\.vimArea) private var area
  let overview: ServersOverview
  @Bindable var feed: ServersFeed
  @Binding var chosen: String?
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
        .frame(maxWidth: Self.widest)
        .padding(.horizontal, Space.lg)
        .padding(.top, Space.pageTop)
        .padding(.bottom, Space.pageBottom)
        .frame(maxWidth: .infinity)
      }
      .scrollEdgeFades()
      .ringRefreshable { await feed.loadSystems(app) }
      .focusable()
      .focusEffectDisabled()
      .onMoveCommand { direction in
        guard let next = neighbour(direction) else { return }

        chosen = next
        withAnimation(.snappy) { scroll.scrollTo(next) }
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
      if picked {
        let vimRing = area.map { VimFocus.shared.showsRing(in: $0) } ?? VimFocus.shared.showsRing

        RoundedRectangle(cornerRadius: Self.radius)
          .strokeBorder(vimRing ? Palette.blue : Palette.accent, lineWidth: VimFocusRing.shared.width)
      }
    }
    .accessibilityAddTraits(picked ? .isSelected : [])
    .itemActions {
      Button(picked ? "Close Details" : "Show Details", systemImage: "sidebar.right") {
        chosen = picked ? nil : system.id
      }

      if let url = overview.url.flatMap({ URL(string: $0) }) {
        Button("Open Beszel", systemImage: "arrow.up.right.square") { openURL(url) }
      }

      Divider()
      Button("Copy Name", systemImage: "doc.on.doc") { Clipboard.copy(system.name) }
    }
    .id(system.id)
  }

  private var across: Int { max(1, Int((width + Self.gap) / (Self.least + Self.gap))) }

  private func neighbour(_ direction: MoveCommandDirection) -> String? {
    let ids = overview.systems.map(\.id)

    guard let at = chosen.flatMap({ ids.firstIndex(of: $0) }) else { return ids.first }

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
