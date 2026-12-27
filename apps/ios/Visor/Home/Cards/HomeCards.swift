import SwiftUI
import VisorKit

struct HomeCardView: View {
  let card: HomeCard

  var body: some View {
    switch card.kind {
    case .needs: NeedsYouCard()
    case .today: TodayCard()
    case .todos: TodosCard()
    case .working: WorkingCard()
    case .weather: WeatherCard(shows: card.shows)
    case .clock: ClockCard()
    case .server: ServerCard(system: card.system)
    case .containers: ContainersCard()
    }
  }
}

struct HomeCardFrame<Content: View>: View {
  let kind: HomeCard.Kind
  var title: String?
  var link: (label: String, route: Route)?
  @ViewBuilder let content: Content

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: 10) {
        RowIcon(symbol: kind.symbol, size: 24)
        Text(title ?? kind.title).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.muted)
        Spacer()

        if let link {
          NavigationLink(value: link.route) {
            HStack(spacing: 4) {
              Text(link.label)
              Image(systemName: "chevron.right").font(.caption.weight(.semibold))
            }
            .font(.subheadline.weight(.medium))
            .foregroundStyle(Palette.accent)
          }
          .buttonStyle(.plain)
        }
      }
      .padding(.horizontal, 16)
      .padding(.vertical, 12)

      content
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .panel()
    .clipShape(.rect(cornerRadius: 16))
  }
}

struct HomeEmpty: View {
  let symbol: String
  let title: String
  var detail: String?

  var body: some View {
    HStack(spacing: 12) {
      Image(systemName: symbol).font(.title3).foregroundStyle(Palette.dim).frame(width: 24)

      VStack(alignment: .leading, spacing: 2) {
        Text(title).font(.subheadline.weight(.medium)).foregroundStyle(Palette.text)
        if let detail { Text(detail).font(.footnote).foregroundStyle(Palette.dim) }
      }
    }
    .padding(.horizontal, 16)
    .padding(.bottom, 14)
  }
}

private struct HomeRow<Leading: View>: View {
  @ViewBuilder let leading: Leading
  let title: String
  var detail: String?

  var body: some View {
    HStack(spacing: 12) {
      leading.frame(minWidth: 56, alignment: .leading)

      VStack(alignment: .leading, spacing: 2) {
        Text(title).foregroundStyle(Palette.text).lineLimit(1)
        if let detail, !detail.isEmpty { Text(detail).font(.footnote).foregroundStyle(Palette.dim).lineLimit(1) }
      }

      Spacer(minLength: 0)
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 9)
    .contentShape(.rect)
  }
}

private struct HomeRowsGhost: View {
  let label: String
  var rows = 3
  var leading = "10:00 AM"

  var body: some View {
    ForEach(0..<rows, id: \.self) { index in
      HomeRow(leading: { Text(leading).font(.mono(13)) }, title: GhostSamples.line(index))
        .ghostRow(index, label: label)
    }
    .padding(.bottom, 4)
  }
}

struct NeedsYouCard: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    HomeCardFrame(
      kind: .needs, link: app.live.needs.rows.isEmpty ? nil : ("All \(app.live.needs.rows.count)", Route.needsYou)
    ) {
      if let problem = app.live.needsProblem {
        HomeEmpty(symbol: "exclamationmark.triangle", title: "Can't read what needs you", detail: problem)
      } else if !app.live.needsLoaded {
        ForEach(Array(GhostSamples.needs.prefix(3).enumerated()), id: \.offset) { index, row in
          Divider().overlay(Palette.borderSubtle)
          NeedRowView(row: row).ghostRow(index, label: "Loading what needs you")
        }
      } else if app.live.needs.rows.isEmpty {
        HomeEmpty(symbol: "checkmark.circle", title: "Nothing needs you", detail: "Approvals and questions show here.")
      } else {
        ForEach(app.live.needs.rows.prefix(3)) { row in
          Divider().overlay(Palette.borderSubtle)
          NeedRowView(row: row)
        }
      }
    }
  }
}

struct TodayCard: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    HomeCardFrame(kind: .today, link: ("Calendar", Route.calendar)) {
      TimelineView(.everyMinute) { context in
        VStack(alignment: .leading, spacing: 0) {
          switch app.homeSources.today(app.dashboard, live: app.live, now: context.date) {
          case .events(let today):
            if today.isEmpty {
              HomeEmpty(
                symbol: "calendar.badge.checkmark", title: "Free for the rest of today",
                detail: "Nothing else on your calendar.")
            }

            ForEach(today.prefix(4)) { event in
              NavigationLink(value: Route.calendar) {
                HomeRow(
                  leading: {
                    Text(event.startTime)
                      .font(.mono(13)).foregroundStyle(EventRow.tint(event))
                  }, title: event.title, detail: event.location)
              }
              .buttonStyle(.plain)
            }
          case .unreadable(let problem):
            HomeEmpty(symbol: "exclamationmark.triangle", title: "Can't read your calendar", detail: problem)
          case .reading:
            HomeRowsGhost(label: "Loading today", rows: 2)
          }
        }
      }
    }
  }
}

struct TodosCard: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    let open = app.dashboard?.openTodos ?? []

    HomeCardFrame(kind: .todos, link: open.isEmpty ? nil : ("All \(open.count)", Route.todos)) {
      if app.dashboard == nil {
        ForEach(Array(GhostSamples.todos.prefix(Self.shown).enumerated()), id: \.offset) { index, todo in
          HomeTodoRow(todo: todo) {}.ghostRow(index, label: "Loading todos")
        }
      } else if open.isEmpty {
        HomeEmpty(symbol: "checkmark.circle", title: "All done", detail: "New todos show here.")
      } else {
        ForEach(open.prefix(Self.shown)) { todo in HomeTodoRow(todo: todo) { app.toggle(todo) } }
      }

      Button {
        app.addingTodo = true
      } label: {
        HStack(spacing: 10) {
          Text("What needs doing?").foregroundStyle(Palette.dim)
          Spacer(minLength: 0)
          Image(systemName: "plus").foregroundStyle(Palette.muted)
        }
        .padding(.horizontal, 14)
        .frame(minHeight: 44)
        .overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(Palette.border) }
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityLabel("Add a todo")
      .padding(.horizontal, 16)
      .padding(.top, 6)
      .padding(.bottom, 16)
    }
  }

  private static let shown = 4
}

private struct HomeTodoRow: View {
  let todo: OwnerTodo
  let toggle: () -> Void

  var body: some View {
    HStack(spacing: 12) {
      TodoCircle(todo: todo, toggle: toggle)

      NavigationLink(value: Route.todos) {
        HStack(spacing: 8) {
          Text(todo.title).foregroundStyle(Palette.text).lineLimit(1)
          Spacer(minLength: 0)

          if let due = todo.dueLine(time: false) {
            Text(due).font(.footnote).foregroundStyle(todo.overdue ? Palette.yellow : Palette.dim).lineLimit(1)
              .layoutPriority(1)
          }
        }
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 9)
  }
}

struct WorkingCard: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    let running = app.dashboard?.running ?? []
    let next = app.dashboard?.nextCrons ?? []

    HomeCardFrame(kind: .working, link: running.count > 3 ? ("\(running.count) running", Route.work) : nil) {
      if app.dashboard == nil {
        HomeRowsGhost(label: "Loading what's working")
      } else if running.isEmpty && next.isEmpty {
        HomeEmpty(
          symbol: "waveform.path.ecg", title: "Nothing running",
          detail: "Agents show here while they work, with the crons that run next.")
      } else {
        ForEach(running.prefix(3)) { item in
          NavigationLink(value: Route.conversation(item.key)) {
            HomeRow(
              leading: { LoadingRing(size: .small) }, title: item.summary,
              detail: item.runningDetail)
          }
          .buttonStyle(.plain)
        }

        ForEach(next.prefix(max(0, 4 - min(running.count, 3)))) { cron in
          HomeRow(
            leading: {
              Text(cron.nextRunLabel)
                .font(.mono(13)).foregroundStyle(Palette.muted)
            }, title: cron.name ?? "Cron")
        }
      }
    }
  }
}

struct WeatherCard: View {
  @Environment(AppModel.self) private var app
  let shows: HomeCard.Shows

  var body: some View {
    HomeCardFrame(kind: .weather, title: shows == .now ? "Weather" : "Weather · \(shows.title)") {
      if let dashboard = app.dashboard, dashboard.homeAssistant?.connected != true {
        HomeEmpty(symbol: "cloud", title: "No weather yet", detail: "Connect Home Assistant in Settings, Connectors.")
      } else if let forecast = app.homeSources.forecast, app.dashboard != nil {
        switch shows {
        case .now: now(forecast)
        case .hourly: hours(forecast.hourly)
        case .daily: days(forecast.daily)
        }
      } else {
        ghost
      }
    }
  }

  private func degrees(_ value: Double) -> String { "\(Int(value.rounded()))°" }

  private var ghost: some View {
    HStack(spacing: 16) {
      Image(systemName: "cloud.sun").font(.system(size: 40))

      VStack(alignment: .leading, spacing: 2) {
        Text("62°").font(.mono(40, weight: .semibold))
        Text("Partly cloudy")
      }

      Spacer()

      VStack(alignment: .trailing, spacing: 4) {
        Text("H 64°  L 48°").font(.mono(13))
        Text("Feels 60°").font(.footnote)
      }
    }
    .padding(.horizontal, 16)
    .padding(.bottom, 16)
    .ghost(label: "Loading the weather")
  }

  @ViewBuilder private func now(_ forecast: Forecast) -> some View {
    if let now = forecast.now ?? app.homeSources.weather.map({ Forecast.Now(reading: $0) }) {
      HStack(alignment: .center, spacing: 16) {
        WeatherGlyph(condition: now.condition).font(.system(size: 40))

        VStack(alignment: .leading, spacing: 2) {
          Text(degrees(now.temperature)).font(.mono(40, weight: .semibold)).foregroundStyle(Palette.text)
          Text(HomeWeather.words(now.condition).capitalized).foregroundStyle(Palette.muted)
        }

        Spacer()

        VStack(alignment: .trailing, spacing: 4) {
          if let day = forecast.daily.first {
            Text("H \(degrees(day.high))  L \(day.low.map(degrees) ?? "–")").font(.mono(13)).foregroundStyle(
              Palette.muted)
          }
          if let feels = now.apparent { Text("Feels \(degrees(feels))").font(.footnote).foregroundStyle(Palette.dim) }
          if let humidity = now.humidity {
            Text("\(Int(humidity))% humidity").font(.footnote).foregroundStyle(Palette.dim)
          }
        }
      }
      .padding(.horizontal, 16)
      .padding(.bottom, 16)
    } else {
      HomeEmpty(symbol: "cloud", title: "No reading yet", detail: "Home Assistant hasn't sent the weather.")
    }
  }

  private func hours(_ hours: [Forecast.Hour]) -> some View {
    ScrollView(.horizontal) {
      HStack(spacing: 18) {
        ForEach(hours.prefix(12)) { hour in
          VStack(spacing: 6) {
            Text(hour.date.map { $0.formatted(.dateTime.hour()) } ?? "").font(.caption).foregroundStyle(Palette.dim)
            WeatherGlyph(condition: hour.condition).font(.title3)
              .frame(height: 26)
            Text(degrees(hour.temperature)).font(.mono(15, weight: .medium)).foregroundStyle(Palette.text)
            if let rain = hour.precipitation, rain >= 10 {
              Text("\(Int(rain))%").font(.caption2).foregroundStyle(Palette.blue)
            }
          }
        }
      }
      .padding(.horizontal, 16)
    }
    .scrollIndicators(.hidden)
    .padding(.bottom, 14)
  }

  private func days(_ days: [Forecast.Day]) -> some View {
    let low = days.compactMap(\.low).min() ?? days.map(\.high).min() ?? 0
    let high = days.map(\.high).max() ?? 1

    return VStack(spacing: 0) {
      ForEach(days.prefix(7)) { day in
        HStack(spacing: 12) {
          Text(
            day.day.map { Calendar.current.isDateInToday($0) ? "Today" : $0.formatted(.dateTime.weekday(.abbreviated)) }
              ?? ""
          )
          .frame(width: 52, alignment: .leading)
          .foregroundStyle(Palette.text)
          WeatherGlyph(condition: day.condition).frame(width: 28)
          Text(day.low.map(degrees) ?? "").font(.mono(14)).foregroundStyle(Palette.dim).frame(
            width: 40, alignment: .trailing)
          TemperatureBar(low: day.low ?? day.high, high: day.high, range: low...max(high, low + 1))
          Text(degrees(day.high)).font(.mono(14)).foregroundStyle(Palette.text).frame(width: 40, alignment: .leading)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 6)
      }
    }
    .padding(.bottom, 10)
  }
}

struct ClockCard: View {
  var body: some View {
    HomeCardFrame(kind: .clock) {
      TimelineView(.everyMinute) { context in
        VStack(alignment: .leading, spacing: 4) {
          Text(context.date.formatted(date: .omitted, time: .shortened))
            .font(.mono(44, weight: .semibold))
            .foregroundStyle(Palette.text)
            .contentTransition(.numericText())
          Text(context.date.formatted(.dateTime.weekday(.wide).month(.wide).day()))
            .foregroundStyle(Palette.muted)
        }
        .padding(.horizontal, 16)
        .padding(.bottom, 16)
      }
    }
  }
}

struct ServerCard: View {
  @Environment(AppModel.self) private var app
  let system: String?

  var body: some View {
    let shown =
      app.homeSources.servers?.systems.first { $0.id == system }
      ?? (system == nil ? app.homeSources.servers?.systems.first : nil)

    HomeCardFrame(kind: .server, title: shown?.name ?? "Server") {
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
    VStack(alignment: .leading, spacing: 12) {
      HStack(spacing: 8) {
        Circle().fill(ServerState.color(shown.status)).frame(width: 8, height: 8)
        Text(ServerText.status(shown.status, uptime: shown.uptime)).font(.footnote.weight(.medium))
          .foregroundStyle(ServerState.color(shown.status))
      }

      Spark(points: shown.spark ?? []).frame(height: 48)

      HStack(spacing: 14) {
        Meter(label: "CPU", percent: shown.cpu)
        Meter(label: "Memory", percent: shown.memoryPercent)
        Meter(label: "Disk", percent: shown.diskPercent)
      }
    }
    .padding(.horizontal, 16)
    .padding(.bottom, 16)
  }
}

private struct Meter: View {
  let label: String
  let percent: Double

  var body: some View {
    VStack(alignment: .leading, spacing: 5) {
      HStack {
        Text(label).font(.caption).foregroundStyle(Palette.dim)
        Spacer()
        Text("\(Int(percent.rounded()))%").font(.mono(12)).foregroundStyle(Palette.text)
      }

      SegmentedBar(fraction: percent / 100, tint: ServerState.toneColor(percent)).accessibilityHidden(true)
    }
  }
}

struct ContainersCard: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    HomeCardFrame(kind: .containers) {
      if let servers = app.homeSources.servers, !servers.connected {
        HomeEmpty(symbol: "shippingbox", title: "Beszel isn't connected", detail: "Connect it in Settings, Connectors.")
      } else if let containers = app.homeSources.servers?.containers, !containers.isEmpty {
        ForEach(containers.prefix(5)) { container in
          let row = HomeRow(
            leading: {
              HStack(spacing: 6) {
                if let health = container.health, health != .none {
                  Circle().fill(ServerState.healthColor(health)).frame(width: 7, height: 7)
                }
                Text("\(String(format: "%.1f", container.cpu))%").font(.mono(13)).foregroundStyle(Palette.orange)
              }
            }, title: container.name,
            detail:
              "\(container.system) · \(Int64(container.memory).formatted(.byteCount(style: .memory)))"
          )

          if let systemId = container.systemId {
            NavigationLink(
              value: Route.container(
                systemId: systemId, systemName: container.system,
                ref: container.containerId ?? container.name, containerId: container.containerId,
                name: container.name)
            ) {
              row
            }
            .buttonStyle(.plain)
          } else {
            row
          }
        }
        .padding(.bottom, 4)
      } else if app.homeSources.servers == nil {
        HomeRowsGhost(label: "Loading the containers", leading: "1.0%")
      } else {
        HomeEmpty(symbol: "shippingbox", title: "No containers yet")
      }
    }
  }
}

extension Dashboard {
  var openTodos: [OwnerTodo] {
    (todos ?? []).filter { !$0.done }.sorted { ($0.due ?? .distantFuture) < ($1.due ?? .distantFuture) }
  }
}
