import SwiftUI
import VisorKit

struct ServerDetailView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL
  let id: String
  let name: String
  @State private var range = ServerRanges.all.first ?? "1h"
  @State private var reading = Resource<ServerDetail>()

  var body: some View {
    List {
      if let detail {
        ServerStatusSection(system: detail.system)
        ServerNowSection(system: detail.system)
        ServerDetailCharts(detail: detail, range: range)
        ServerContainersSection(detail: detail) { item, busiest in
          NavigationLink(value: item.route) {
            ServerContainerRow(item: item, busiest: busiest)
          }
        }
      } else if let problem = reading.problem {
        Text(problem).foregroundStyle(Palette.red).listRowBackground(Palette.panel)
      } else {
        ServerDetailGhost(name: name)
      }
    }
    .listScreen()
    .pageTitle(detail?.system.name ?? name)
    .barItems {
      if let raw = detail?.url, let url = URL(string: raw) {
        ToolbarItem(placement: .topBarTrailing) {
          Button("Open Beszel", systemImage: "safari") { openURL(url) }
        }
      }
    }
    .pinnedBar(.top) {
      Picker("Range", selection: $range) {
        ForEach(ServerRanges.all, id: \.self) { Text($0).tag($0) }
      }
      .segmentedTabs(range)
    }
    .task(id: range) { await follow() }
    .ringRefreshable { await load() }
  }

  private var detail: ServerDetail? { reading.value }

  private func follow() async {
    await load()
    await reading.poll(app.client, every: ServerText.poll) { _ in
      try await app.queries.fetch(ServersService.server(id, range: range))
    }
  }

  private func load() async {
    await reading.load(app.client) { _ in try await app.queries.fetch(ServersService.server(id, range: range)) }
  }
}
