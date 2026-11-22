import SwiftUI
import VisorKit

extension HomeCard.Kind {
  var title: String {
    switch self {
    case .needs: "Needs you"
    case .today: "Today"
    case .todos: "Todos"
    case .working: "Working"
    case .weather: "Weather"
    case .clock: "Clock"
    case .server: "Server"
    case .containers: "Busiest containers"
    }
  }

  var symbol: String {
    switch self {
    case .needs: "checkmark.shield"
    case .today: "calendar"
    case .todos: "checklist"
    case .working: "waveform.path.ecg"
    case .weather: "cloud.sun"
    case .clock: "clock"
    case .server: "server.rack"
    case .containers: "shippingbox"
    }
  }

  var hint: String {
    switch self {
    case .needs: "What's waiting on you"
    case .today: "The rest of the day"
    case .todos: "Open ones, soonest first"
    case .working: "Agents and next crons"
    case .weather: "Now, the hours or the days"
    case .clock: "Time and date"
    case .server: "One system from Beszel"
    case .containers: "Across your servers"
    }
  }

  var tint: Color {
    switch self {
    case .needs: Palette.yellow
    case .today: Palette.red
    case .todos: Palette.green
    case .working: Palette.accent
    case .weather: Palette.blue
    case .clock: Palette.purple
    case .server: Palette.cyan
    case .containers: Palette.orange
    }
  }
}

extension HomeCard.Shows {
  var title: String {
    switch self {
    case .now: "Now"
    case .hourly: "Hours"
    case .daily: "Days"
    }
  }
}

/// One of Home's cards, as Customize Home arranged them.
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

/// A Home card's panel: its coloured icon and title, a link to where it comes from, then its rows.
struct HomeCardFrame<Content: View>: View {
  let kind: HomeCard.Kind
  var title: String?
  var link: (label: String, route: Route)?
  @ViewBuilder let content: Content

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: 10) {
        TintedIcon(symbol: kind.symbol, tint: kind.tint, size: 24)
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
  }
}

/// What a card says when it has nothing to show.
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

/// A row in a card: a time or mark at the left in mono, then its text.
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

/// A card's rows on their way: a time or figure at the left, then a title.
private struct HomeRowsGhost: View {
  let label: String
  var rows = 3
  var leading = "10:00 AM"

  var body: some View {
    ForEach(0..<rows, id: \.self) { index in
      HomeRow(leading: { Text(leading).font(.mono(13)) }, title: GhostSamples.line(index))
        .ghost(index, label: index == 0 ? label : nil)
    }
    .padding(.bottom, 4)
  }
}

/// The first few things that need the owner, each with its next step when it has one.
struct NeedsYouCard: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    HomeCardFrame(
      kind: .needs, link: app.needRows.isEmpty ? nil : ("All \(app.needRows.count)", Route.needsYou)
    ) {
      if let problem = app.live.needsProblem {
        HomeEmpty(symbol: "exclamationmark.triangle", title: "Can't read what needs you", detail: problem)
      } else if !app.needsLoaded {
        ForEach(Array(GhostSamples.needs.prefix(3).enumerated()), id: \.offset) { index, row in
          Divider().overlay(Palette.borderSubtle)
          NeedRowView(row: row).ghost(index, label: index == 0 ? "Loading what needs you" : nil)
        }
      } else if app.needRows.isEmpty {
        HomeEmpty(symbol: "checkmark.circle", title: "Nothing needs you", detail: "Approvals and questions show here.")
      } else {
        ForEach(app.needRows.prefix(3)) { row in
          Divider().overlay(Palette.borderSubtle)
          NeedRowView(row: row)
        }
      }
    }
  }
}

/// What's left of today on the owner's calendars.
struct TodayCard: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    HomeCardFrame(kind: .today, link: ("Calendar", Route.calendar)) {
      if let today = app.homeSources.today {
        if today.isEmpty {
          HomeEmpty(
            symbol: "calendar.badge.checkmark", title: "Free for the rest of today",
            detail: "Nothing else on your calendar.")
        }

        ForEach(today.prefix(4)) { event in
          NavigationLink(value: Route.calendar) {
            HomeRow(
              leading: {
                Text(event.allDay ? "All day" : event.start.formatted(date: .omitted, time: .shortened))
                  .font(.mono(13)).foregroundStyle(EventRow.tint(event))
              }, title: event.title, detail: event.location)
          }
          .buttonStyle(.plain)
        }
      } else {
        HomeRowsGhost(label: "Loading today", rows: 2)
      }
    }
  }
}

/// Open todos, soonest due first, done with a tap.
struct TodosCard: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    let open = (app.dashboard?.todos ?? []).filter { !$0.done }
      .sorted { ($0.due ?? .distantFuture) < ($1.due ?? .distantFuture) }

    HomeCardFrame(kind: .todos, link: ("Todos", Route.todos)) {
      if app.dashboard == nil {
        ForEach(Array(GhostSamples.todos.prefix(3).enumerated()), id: \.offset) { index, todo in
          TodoRow(todo: todo, toggle: {}, open: {})
            .padding(.horizontal, 16)
            .padding(.vertical, 6)
            .ghost(index, label: index == 0 ? "Loading todos" : nil)
        }
        .padding(.bottom, 6)
      } else if open.isEmpty {
        HomeEmpty(symbol: "checkmark.circle", title: "All done", detail: "New todos show here.")
      } else {
        ForEach(open.prefix(4)) { todo in
          TodoRow(todo: todo, toggle: { app.toggle(todo) }, open: { app.path.append(.todos) })
            .padding(.horizontal, 16)
            .padding(.vertical, 6)
        }
        .padding(.bottom, 6)
      }
    }
  }
}

/// What agents are working on now, then the crons that run next.
struct WorkingCard: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    let running = app.dashboard?.running ?? []
    let next = (app.dashboard?.crons ?? [])
      .filter { $0.enabled != false && ($0.nextRun ?? .distantPast) > .now }
      .sorted { ($0.nextRunAt ?? "") < ($1.nextRunAt ?? "") }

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
              leading: { ProgressView().controlSize(.small).tint(Palette.accent) }, title: item.summary,
              detail: [item.shownKey, item.isChat ? nil : item.stageName].compactMap { $0 }.joined(separator: " · "))
          }
          .buttonStyle(.plain)
        }

        ForEach(next.prefix(max(0, 4 - min(running.count, 3)))) { cron in
          HomeRow(
            leading: {
              Text(cron.nextRun.map(Self.when) ?? "")
                .font(.mono(13)).foregroundStyle(Palette.muted)
            }, title: cron.name ?? "Cron")
        }
      }
    }
  }

  private static func when(_ date: Date) -> String {
    Calendar.current.isDateInToday(date)
      ? date.formatted(date: .omitted, time: .shortened) : date.formatted(.dateTime.weekday(.abbreviated).hour())
  }
}

/// Home Assistant's weather: now, the next hours, or the next days.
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

  // The weather now, on its way.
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
    // Without the forecast's own reading, the greeting's weather line stands in.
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

/// A condition's symbol in colour: the cloud in the text's, and the sun, rain, snow or lightning in
/// their own.
struct WeatherGlyph: View {
  let condition: String

  var body: some View {
    let symbol = HomeWeather.symbol(condition)
    let accent = Self.accent(condition)

    Image(systemName: symbol)
      .symbolRenderingMode(.palette)
      .foregroundStyle(symbol.hasPrefix("cloud") || symbol == "wind" ? Palette.text : accent, accent)
  }

  private static func accent(_ condition: String) -> Color {
    switch condition {
    case "sunny", "partlycloudy", "lightning", "lightning-rainy", "exceptional": Palette.yellow
    case "rainy", "pouring": Palette.blue
    case "snowy", "snowy-rainy", "hail": Palette.cyan
    case "clear-night": Palette.purple
    default: Palette.muted
    }
  }
}

/// A day's span between the week's coldest and warmest, as the system's Weather draws it.
private struct TemperatureBar: View {
  let low: Double
  let high: Double
  let range: ClosedRange<Double>

  var body: some View {
    GeometryReader { geometry in
      let width = geometry.size.width
      let span = range.upperBound - range.lowerBound
      let start = (low - range.lowerBound) / span * width
      let end = (high - range.lowerBound) / span * width

      Capsule().fill(Palette.panelDark)
        .overlay(alignment: .leading) {
          Capsule()
            .fill(
              LinearGradient(
                colors: [Palette.cyan, Palette.yellow, Palette.orange], startPoint: .leading, endPoint: .trailing)
            )
            .frame(width: max(6, end - start))
            .offset(x: start)
        }
    }
    .frame(height: 5)
  }
}

/// The time and date, large, in the brand's mono.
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

/// One Beszel system: whether it's up, its CPU over the hour, and how full it is.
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
      } else if let sample = GhostSamples.systems.first {
        reading(sample).ghost(label: "Loading the server")
      }
    }
  }

  private func reading(_ shown: ServersOverview.System) -> some View {
    VStack(alignment: .leading, spacing: 12) {
      HStack(spacing: 8) {
        Circle().fill(ServerState.color(shown.status)).frame(width: 8, height: 8)
        Text(shown.status.capitalized).font(.footnote.weight(.medium)).foregroundStyle(
          ServerState.color(shown.status))
        if let uptime = shown.uptime {
          Text("Up \(Duration.seconds(uptime).formatted(.units(allowed: [.days, .hours], width: .narrow)))")
            .font(.footnote).foregroundStyle(Palette.dim)
        }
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

      ProgressView(value: min(max(percent, 0), 100), total: 100)
        .tint(percent > 90 ? Palette.red : percent > 75 ? Palette.yellow : Palette.cyan)
    }
  }
}

/// The busiest containers across every Beszel system.
struct ContainersCard: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    HomeCardFrame(kind: .containers) {
      if let servers = app.homeSources.servers, !servers.connected {
        HomeEmpty(symbol: "shippingbox", title: "Beszel isn't connected", detail: "Connect it in Settings, Connectors.")
      } else if let containers = app.homeSources.servers?.containers, !containers.isEmpty {
        ForEach(containers.prefix(5)) { container in
          HomeRow(
            leading: {
              Text("\(String(format: "%.1f", container.cpu))%").font(.mono(13)).foregroundStyle(Palette.orange)
            }, title: container.name,
            detail:
              "\(container.system) · \(Int64(container.memory).formatted(.byteCount(style: .memory)))"
          )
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
