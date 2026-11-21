import Charts
import SwiftUI
import VisorKit

/// Beszel's systems, as the web's Servers page lists them: each one's state, its CPU over the last
/// hour and how full it is, opening to its charts.
struct ServersView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL

  var body: some View {
    List {
      if let servers = app.homeSources.servers, !servers.connected {
        ContentUnavailableView(
          "Beszel isn't connected", systemImage: "server.rack",
          description: Text(servers.error ?? "Connect it in Settings, Connectors.")
        )
        .listRowBackground(Color.clear)
      }

      if app.homeSources.servers == nil {
        ForEach(Array(GhostSamples.systems.enumerated()), id: \.offset) { index, system in
          row(system).ghost(index, label: index == 0 ? "Loading servers" : nil).listRowBackground(Palette.panel)
        }
      }

      ForEach(app.homeSources.servers?.systems ?? []) { system in
        NavigationLink(value: Route.server(system.id, system.name)) {
          row(system)
        }
        .listRowBackground(Palette.panel)
      }
    }
    .scrollContentBackground(.hidden)
    .screenBackground()
    .navigationTitle("Servers")
    .toolbarTitleDisplayMode(.large)
    .toolbar {
      if let url = app.homeSources.servers?.url.flatMap(URL.init(string:)) {
        ToolbarItem(placement: .topBarTrailing) {
          Button("Open Beszel", systemImage: "safari") { openURL(url) }
        }
      }
    }
    .task {
      while !Task.isCancelled {
        await app.homeSources.loadServers()
        try? await Task.sleep(for: .seconds(30))
      }
    }
    .refreshable { await app.homeSources.loadServers() }
    .paletteButton()
  }

  private func row(_ system: ServersOverview.System) -> some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack {
        Circle().fill(ServerState.color(system.status)).frame(width: 8, height: 8)
        Text(system.name).font(.headline).foregroundStyle(Palette.text)
        Spacer()
        Text("\(Int(system.cpu.rounded()))% CPU").font(.mono(12)).foregroundStyle(Palette.muted)
      }

      Spark(points: system.spark ?? []).frame(height: 36)

      HStack(spacing: 16) {
        Text("Memory \(Int(system.memoryPercent.rounded()))%")
        Text("Disk \(Int(system.diskPercent.rounded()))%")
      }
      .font(.mono(12))
      .foregroundStyle(Palette.dim)
    }
    .padding(.vertical, 4)
  }
}

/// One system's charts over a range: CPU, memory and network, then its busiest containers.
struct ServerDetailView: View {
  @Environment(AppModel.self) private var app
  let id: String
  let name: String
  @State private var range = ServerRanges.all.first ?? "1h"
  @State private var reading = Resource<ServerDetail>()

  var body: some View {
    List {
      Section {
        Picker("Range", selection: $range) {
          ForEach(ServerRanges.all, id: \.self) { Text($0).tag($0) }
        }
        .pickerStyle(.segmented)
        .listRowBackground(Color.clear)
        .listRowInsets(EdgeInsets())
      }

      if let detail {
        Section {
          HStack(spacing: 8) {
            Circle().fill(ServerState.color(detail.system.status)).frame(width: 8, height: 8)
            Text(detail.system.status.capitalized).foregroundStyle(ServerState.color(detail.system.status))
            Spacer()

            if let uptime = detail.system.uptime {
              Text("Up \(Duration.seconds(uptime).formatted(.units(allowed: [.days, .hours], width: .narrow)))")
                .foregroundStyle(Palette.muted)
            }
          }
          .font(.subheadline)
        }
        .listRowBackground(Palette.panel)

        chart("CPU", detail.series.cpu, color: Palette.cyan, unit: "%", detail: detail)
        chart("Memory", detail.series.memory, color: Palette.purple, bytes: true, detail: detail)
        chart("Network in", detail.series.recv, color: Palette.green, bytes: true, perSecond: true, detail: detail)
        chart("Network out", detail.series.sent, color: Palette.orange, bytes: true, perSecond: true, detail: detail)

        if !detail.containers.isEmpty {
          Section("Containers") {
            ForEach(detail.containers.prefix(20)) { container in
              HStack {
                Text(container.name).font(.mono(13)).foregroundStyle(Palette.text).lineLimit(1)
                Spacer()
                Text("\(String(format: "%.1f", container.cpu))%").font(.mono(12)).foregroundStyle(Palette.orange)
                Text(Int64(container.memory).formatted(.byteCount(style: .memory))).font(.mono(12))
                  .foregroundStyle(Palette.dim)
                  .frame(width: 72, alignment: .trailing)
              }
            }
          }
          .listRowBackground(Palette.panel)
        }
      } else if let problem = reading.problem {
        Text(problem).foregroundStyle(Palette.red).listRowBackground(Palette.panel)
      } else {
        Section {
          Text("Up for a while").font(.subheadline).ghost(label: "Loading \(name)")
        }
        .listRowBackground(Palette.panel)

        ForEach(Array(["CPU", "Memory", "Network in", "Network out"].enumerated()), id: \.offset) { index, title in
          Section {
            VStack(alignment: .leading, spacing: 8) {
              HStack {
                Text(title).font(.subheadline.weight(.semibold))
                Spacer()
                Text("12%").font(.mono(13))
              }

              RoundedRectangle(cornerRadius: 6).fill(Palette.border).frame(height: 110)
            }
            .padding(.vertical, 4)
            .ghost(index + 1)
          }
          .listRowBackground(Palette.panel)
        }
      }
    }
    .scrollContentBackground(.hidden)
    .screenBackground()
    .navigationTitle(name)
    .toolbarTitleDisplayMode(.large)
    .task(id: range) { await load() }
    .refreshable { await load() }
  }

  private var detail: ServerDetail? { reading.value }

  private func load() async {
    await reading.load(app.client) {
      try await $0.get(
        VisorClient.path("/api/servers/\(VisorClient.escape(id))", ["range": range]), as: ServerDetail.self)
    }
  }

  private func chart(
    _ title: String, _ values: [Double], color: Color, unit: String = "", bytes: Bool = false, perSecond: Bool = false,
    detail: ServerDetail
  ) -> some View {
    let points = zip(detail.series.at, values).map { (Date(timeIntervalSince1970: $0 / 1000), $1) }
    let last = values.last ?? 0
    let shown =
      bytes
      ? Int64(last).formatted(.byteCount(style: .memory)) + (perSecond ? "/s" : "") : "\(Int(last.rounded()))\(unit)"

    return Section {
      VStack(alignment: .leading, spacing: 8) {
        HStack {
          Text(title).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.muted)
          Spacer()
          Text(shown).font(.mono(13)).foregroundStyle(Palette.text)
        }

        Chart(points, id: \.0) { point in
          AreaMark(x: .value("Time", point.0), y: .value(title, point.1))
            .foregroundStyle(
              LinearGradient(colors: [color.opacity(0.35), .clear], startPoint: .top, endPoint: .bottom))
          LineMark(x: .value("Time", point.0), y: .value(title, point.1)).foregroundStyle(color)
        }
        .chartYAxis(.hidden)
        .chartXAxis {
          AxisMarks(values: .automatic(desiredCount: 4)) { _ in
            AxisValueLabel().foregroundStyle(Palette.dim)
          }
        }
        .frame(height: 110)
      }
      .padding(.vertical, 4)
    }
    .listRowBackground(Palette.panel)
  }
}

/// A system's state in its colour.
enum ServerState {
  static func color(_ status: String) -> Color {
    switch status {
    case "up": Palette.green
    case "down": Palette.red
    default: Palette.yellow
    }
  }
}

/// CPU over the last hour, as a small line.
struct Spark: View {
  let points: [[Double]]

  var body: some View {
    Chart(points.compactMap { $0.count == 2 ? ($0[0], $0[1]) : nil }, id: \.0) { point in
      AreaMark(x: .value("Time", Date(timeIntervalSince1970: point.0 / 1000)), y: .value("CPU", point.1))
        .foregroundStyle(
          LinearGradient(colors: [Palette.cyan.opacity(0.35), .clear], startPoint: .top, endPoint: .bottom))
      LineMark(x: .value("Time", Date(timeIntervalSince1970: point.0 / 1000)), y: .value("CPU", point.1))
        .foregroundStyle(Palette.cyan)
    }
    .chartXAxis(.hidden)
    .chartYAxis(.hidden)
    .chartYScale(domain: 0...100)
  }
}
