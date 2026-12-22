import SwiftUI
import VisorKit

private enum ServersMode: String, CaseIterable, Identifiable {
  case systems, containers, vms

  var id: String { rawValue }

  var title: String {
    switch self {
    case .systems: "Systems"
    case .containers: "Containers"
    case .vms: "VMs"
    }
  }
}

struct ServersView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL
  @State private var mode: ServersMode = .systems
  @State private var feed = ServersFeed()
  @State private var narrowing = ContainerNarrowing()
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var vmQuery = ""
  @State private var creatingVm = false

  private var vms: Cached<[Vm]> { app.queries[VmsService.list] }

  var body: some View {
    List {
      switch mode {
      case .systems:
        systemsBody
      case .containers:
        containersBody
      case .vms:
        PhoneVmsSection(query: $vmQuery)
      }
    }
    .listScreen()
    .pageTitle("Servers")
    .pinnedBar(.top) {
      Picker("View", selection: $mode) {
        ForEach(ServersMode.allCases) { item in
          Text(item.title).tag(item)
        }
      }
      .segmentedTabs(mode)
    }
    .toolbar {
      if mode == .systems {
        ToolbarItem(placement: .topBarTrailing) {
          Menu {
            Picker("Range", selection: $feed.range) {
              ForEach(ServerRanges.overview, id: \.self) { Text($0).tag($0) }
            }
          } label: {
            Label(feed.range, systemImage: "clock")
          }
        }
      }

      if mode == .vms {
        ToolbarItem(placement: .topBarTrailing) {
          Button("New VM", systemImage: "plus") { creatingVm = true }
        }
      }

      if let url = feed.beszel(app).flatMap(URL.init(string:)) {
        ToolbarItem(placement: .topBarTrailing) {
          Button("Open Beszel", systemImage: "safari") { openURL(url) }
        }
      }
    }
    .overlay {
      switch mode {
      case .systems:
        ResourceStatus(resource: feed.systems(app), failure: "Can't read the servers", ghosted: true)
      case .containers:
        ResourceStatus(resource: feed.fleet(app), failure: "Can't read the containers", ghosted: true)
      case .vms:
        ResourceStatus(resource: vms, failure: "Can't read the VMs", ghosted: true)
      }
    }
    .sheet(isPresented: $creatingVm) { PhoneCreateVmSheet() }
    .task(id: feed.range) { await feed.followSystems(app) }
    .task(id: mode) {
      switch mode {
      case .systems: break
      case .containers: await feed.followFleet(app)
      case .vms: await vms.watch()
      }
    }
    #if DEBUG
      .task {
        if DemoMode.panel == "vms" { mode = .vms }
      }
    #endif
    .ringRefreshable { await refresh() }
  }

  @ViewBuilder
  private var systemsBody: some View {
    if let overview = feed.overview(app) {
      overviewContent(overview)
    } else if feed.systems(app).loading {
      Section {
        ForEach(Array(GhostSamples.systems.enumerated()), id: \.offset) { index, system in
          ServerCardRow(system: system, range: feed.range)
            .ghostRow(index, label: "Loading servers")
            .listRowBackground(Palette.panel)
        }
      } header: {
        GhostTitle(section: 0, wave: 0)
      }
    }
  }

  @ViewBuilder
  private var containersBody: some View {
    if let fleet = feed.fleet(app).value {
      fleetContent(fleet)
    } else if feed.fleet(app).loading {
      Section {
        ContainerFilterBar(narrowing: $narrowing, items: []).disabled(true)
      } header: {
        GhostTitle(section: 0, wave: 0)
      }
      .listRowBackground(Palette.panel)

      Section {
        ForEach(Array(GhostSamples.containers.enumerated()), id: \.offset) { index, item in
          ServerContainerRow(item: item, busiest: item.cpu, showHost: true)
            .ghostRow(index, label: "Loading the containers")
        }
      }
      .listRowBackground(Palette.panel)
    }
  }

  @ViewBuilder
  private func fleetContent(_ fleet: ContainersOverview) -> some View {
    if fleet.containers.isEmpty {
      NoContainers(fleet: fleet).listRowBackground(Color.clear)
    } else {
      if let error = fleet.error {
        Section { StaleReadings(error: error, retry: refresh) }.listRowBackground(Palette.panel)
      }

      let allItems = fleet.containers.map(ContainerItem.init(fleet:))
      let shown = narrowing.apply(allItems)
      let busiest = shown.map(\.cpu).max() ?? 1

      Section {
        ContainerFilterBar(narrowing: $narrowing, items: allItems, hosts: fleet.hosts)
      } header: {
        ServersReadLine(fleet)
      }
      .listRowBackground(Palette.panel)

      Section {
        if shown.isEmpty {
          Text("No matching containers.")
            .font(.footnote)
            .foregroundStyle(Palette.dim)
        } else {
          ForEach(shown) { item in
            NavigationLink(value: item.route) {
              ServerContainerRow(item: item, busiest: busiest, showHost: true)
            }
          }
        }
      }
      .listRowBackground(Palette.panel)
    }
  }

  @ViewBuilder
  private func overviewContent(_ overview: ServersOverview) -> some View {
    if overview.systems.isEmpty {
      NoSystems(overview: overview).listRowBackground(Color.clear)
    } else {
      if let error = overview.error {
        Section { StaleReadings(error: error, retry: refresh) }.listRowBackground(Palette.panel)
      }

      if let notices = overview.notices, !notices.isEmpty {
        Section {
          ForEach(notices) { notice in
            NavigationLink(value: Route.server(notice.system, notice.name)) {
              Label {
                Text(notice.text).foregroundStyle(Palette.text)
              } icon: {
                Image(systemName: "exclamationmark.triangle.fill")
                  .foregroundStyle(Palette.yellow)
                  .accessibilityHidden(true)
              }
            }
          }
        }
        .listRowBackground(Palette.panel)
      }

      Section {
        ForEach(overview.systems) { system in
          NavigationLink(value: Route.server(system.id, system.name)) {
            ServerCardRow(system: system, range: overview.range ?? feed.range)
          }
          .listRowBackground(Palette.panel)
        }
      } header: {
        ServersReadLine(overview)
      }
    }
  }

  private func refresh() async {
    switch mode {
    case .systems: await feed.loadSystems(app)
    case .containers: await feed.loadFleet(app)
    case .vms: await vms.refresh()
    }
  }
}
