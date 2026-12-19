import SwiftUI
import VisorKit

struct WeatherCard: View {
  @Environment(AppModel.self) private var app
  @Environment(\.homeCardRows) private var rows
  @Environment(\.homeCardRoom) private var room
  let shows: HomeCard.Shows

  var body: some View {
    let sources = app.homeSources
    let now = sources.forecast?.now ?? sources.weather.map { Forecast.Now(reading: $0) }

    HomeCardFrame(kind: .weather, title: shows == .now ? nil : "Weather · \(shows.title)") {
      if rows == 1, let now {
        WeatherGlyph(condition: now.condition)
        Text(Self.degrees(now.temperature)).font(.title3.weight(.semibold)).foregroundStyle(Palette.text)
      }
    } content: {
      if let dashboard = app.dashboard, dashboard.homeAssistant?.connected != true {
        HomeEmpty(symbol: "cloud", title: "No weather yet", detail: "Connect Home Assistant in Settings, Connectors.")
      } else if let forecast = sources.forecast, app.dashboard != nil {
        switch shows {
        case .now:
          if let now {
            NowReading(now: now, today: forecast.daily.first)
          } else {
            HomeEmpty(symbol: "cloud", title: "No reading yet", detail: "Home Assistant hasn't sent the weather.")
          }
        case .hourly: hours(forecast.hourly)
        case .daily: days(forecast.daily)
        }
      } else {
        HomeRowsGhost(label: "Loading the weather")
      }
    }
  }

  static func degrees(_ value: Double) -> String { "\(Int(value.rounded()))°" }

  private func hours(_ hours: [Forecast.Hour]) -> some View {
    GeometryReader { geometry in
      HStack(spacing: 0) {
        ForEach(hours.prefix(max(1, Int(geometry.size.width / 52)))) { hour in
          VStack(spacing: 6) {
            Text(hour.date.map { $0.formatted(.dateTime.hour()) } ?? "").font(.callout).foregroundStyle(Palette.dim)
            WeatherGlyph(condition: hour.condition).font(.title3).frame(height: 24)
            Text(Self.degrees(hour.temperature)).font(.mono(14, weight: .medium)).foregroundStyle(Palette.text)
            Text(hour.precipitation.flatMap { $0 >= 10 ? "\(Int($0))%" : nil } ?? " ")
              .font(.caption).foregroundStyle(Palette.blue)
          }
          .frame(maxWidth: .infinity)
        }
      }
      .frame(maxHeight: .infinity)
    }
  }

  private func days(_ days: [Forecast.Day]) -> some View {
    let shown = days.prefix(HomeRoom.fits(26, in: room))
    let low = shown.compactMap(\.low).min() ?? shown.map(\.high).min() ?? 0
    let high = shown.map(\.high).max() ?? 1

    return VStack(spacing: HomeRoom.gap) {
      ForEach(shown) { day in
        HStack(spacing: 10) {
          Text(
            day.day.map { Calendar.current.isDateInToday($0) ? "Today" : $0.formatted(.dateTime.weekday(.abbreviated)) }
              ?? ""
          )
          .foregroundStyle(Palette.text)
          .frame(width: 46, alignment: .leading)
          WeatherGlyph(condition: day.condition).frame(width: 24)
          Text(day.low.map(Self.degrees) ?? "").font(.mono(13)).foregroundStyle(Palette.dim)
            .frame(width: 34, alignment: .trailing)
          TemperatureBar(low: day.low ?? day.high, high: day.high, range: low...max(high, low + 1))
          Text(Self.degrees(day.high)).font(.mono(13)).foregroundStyle(Palette.text).frame(
            width: 34, alignment: .leading)
        }
        .frame(height: 26)
      }
    }
  }
}

private struct NowReading: View {
  let now: Forecast.Now
  let today: Forecast.Day?

  var body: some View {
    ViewThatFits(in: .vertical) {
      VStack(spacing: 8) {
        Spacer(minLength: 0)
        glance
        Spacer(minLength: 0)
        facts
      }

      glance
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }

  private var glance: some View {
    VStack(spacing: 2) {
      HStack(spacing: 8) {
        WeatherGlyph(condition: now.condition).font(.system(size: 22))
        Text(WeatherCard.degrees(now.temperature)).font(.system(size: 28, weight: .semibold))
          .foregroundStyle(Palette.text)
      }

      Text(HomeWeather.words(now.condition).capitalized).font(.system(size: 14)).foregroundStyle(Palette.muted)
        .lineLimit(1)
    }
  }

  private var facts: some View {
    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 20), count: 2), spacing: 4) {
      fact("High", (today?.high ?? now.high).map(WeatherCard.degrees))
      fact("Low", (today?.low ?? now.low).map(WeatherCard.degrees))
      fact("Wind", now.windSpeed.map { "\(Int($0.rounded())) \(now.windUnit ?? "")" })
      fact("Rain", today?.precipitation.map { "\(Int($0))%" })
    }
    .font(.system(size: 13))
  }

  @ViewBuilder private func fact(_ label: String, _ value: String?) -> some View {
    if let value {
      HStack(spacing: 4) {
        Text(label).foregroundStyle(Palette.muted)
        Spacer(minLength: 0)
        Text(value).foregroundStyle(Palette.text)
      }
      .lineLimit(1)
    }
  }
}

struct ServerCard: View {
  @Environment(AppModel.self) private var app
  let system: String?

  var body: some View {
    let systems = app.homeSources.servers?.systems ?? []
    let shown = system == nil ? systems.first : systems.first { $0.id == system }

    HomeCardFrame(kind: .server, title: shown?.name) {
      HomeCardLink(label: "Servers", route: shown.map { .server($0.id, $0.name) } ?? .servers)
    } content: {
      if let servers = app.homeSources.servers, !servers.connected {
        HomeEmpty(symbol: "server.rack", title: "Beszel isn't connected", detail: "Connect it in Settings, Connectors.")
      } else if let shown {
        reading(shown)
      } else if app.homeSources.servers != nil {
        HomeEmpty(symbol: "server.rack", title: "Not in Beszel now", detail: "Customize picks another system.")
      } else if let sample = GhostSamples.systems.first {
        reading(sample).ghost(label: "Loading the server")
      }
    }
  }

  private func reading(_ shown: ServersOverview.System) -> some View {
    let facts = [shown.os, ServerText.status(shown.status, uptime: shown.uptime)].compactMap { $0 }

    return VStack(alignment: .leading, spacing: 10) {
      HomeMeter(label: "CPU", percent: shown.cpu)
      HomeMeter(label: "Memory", percent: shown.memoryPercent, used: shown.memory?.used)
      HomeMeter(label: "Disk", percent: shown.diskPercent, used: shown.disk?.used)
      Text(facts.joined(separator: ", ")).font(.system(size: 12))
        .foregroundStyle(shown.status == .down ? Palette.red : Palette.muted).lineLimit(1)
      Spark(points: shown.spark ?? []).frame(minHeight: 32)
    }
    .frame(minHeight: 0, alignment: .top)
  }
}

private struct HomeMeter: View {
  let label: String
  let percent: Double
  var used: Double?

  var body: some View {
    VStack(spacing: 4) {
      HStack(spacing: 4) {
        Text(label).foregroundStyle(Palette.muted)
        Spacer()
        Text(ServerText.percent(percent)).foregroundStyle(Palette.text)
        if let used { Text(ServerText.bytes(used)).foregroundStyle(Palette.dim) }
      }
      .monospacedDigit()

      Capsule().fill(Palette.panelLight)
        .overlay(alignment: .leading) {
          GeometryReader { bar in
            Capsule().fill(ServerState.toneColor(percent)).frame(
              width: bar.size.width * min(max(percent, 0), 100) / 100)
          }
        }
        .frame(height: 6)
        .accessibilityHidden(true)
    }
    .font(.system(size: 13))
    .accessibilityElement(children: .combine)
  }
}

struct ContainersCard: View {
  @Environment(AppModel.self) private var app
  @Environment(\.homeCardRoom) private var room
  @Environment(\.inspectedContainer) private var inspected

  var body: some View {
    HomeCardFrame(kind: .containers) {
      HomeCardLink(label: "Servers", route: .servers)
    } content: {
      if let servers = app.homeSources.servers, !servers.connected {
        HomeEmpty(symbol: "shippingbox", title: "Beszel isn't connected", detail: "Connect it in Settings, Connectors.")
      } else if let containers = app.homeSources.servers?.containers, !containers.isEmpty {
        VStack(spacing: HomeRoom.gap) {
          ForEach(containers.prefix(HomeRoom.fits(HomeRoom.row, in: room))) { container in
            row(container)
          }
        }
      } else if app.homeSources.servers != nil {
        HomeEmpty(symbol: "shippingbox", title: "No containers yet")
      } else {
        HomeRowsGhost(label: "Loading containers")
      }
    }
  }

  private func row(_ container: ServersOverview.Container) -> some View {
    HomeRow(title: container.name) {
      inspected?.wrappedValue = ContainerItem(overview: container)
    } leading: {
      Circle().fill(ServerState.healthColor(container.health ?? .none)).frame(width: 7, height: 7)
    } trailing: {
      Text("\(container.system) · \(ServerText.bytes(container.memory))")
      Text(ServerText.containerCPU(container.cpu)).font(.mono(12)).foregroundStyle(Palette.text)
    }
    .disabled(container.systemId == nil || inspected == nil)
  }
}
