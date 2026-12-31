import SwiftUI
import VisorKit

struct OverviewDay: View {
  let day: BotDay

  var body: some View {
    BotCard("Today") {
      DayTimeline(day: day)
    } accessory: {
      DayLegend(states: day.states)
    }
  }
}

struct OverviewDid: View {
  @Environment(AppModel.self) private var app
  let events: [BotOverview.Event]

  var body: some View {
    BotCard("What it did") {
      if events.isEmpty { Text("Nothing yet.").font(.desk(.note)).foregroundStyle(Palette.muted) }

      ForEach(days, id: \.day) { day, events in
        VStack(alignment: .leading, spacing: 0) {
          if !Calendar.current.isDateInToday(day) {
            Text(day.formatted(.dateTime.weekday(.wide).month(.abbreviated).day())).heading().padding(
              .bottom, Space.xxs)
          }

          ForEach(Array(events.enumerated()), id: \.element.id) { index, event in
            OverviewEvent(event: event).cardHairline(index > 0)
          }
        }
      }
    } accessory: {
      Button("All chats") { app.show(Place.chats.path) }.cardAction()
    }
  }

  private var days: [(day: Date, events: [BotOverview.Event])] {
    let byDay = Dictionary(grouping: events) { event in
      Calendar.current.startOfDay(for: ISO8601.date(event.at) ?? .distantPast)
    }

    return byDay.sorted { $0.key > $1.key }.map { ($0.key, $0.value) }
  }
}

private struct OverviewEvent: View {
  @Environment(AppModel.self) private var app
  let event: BotOverview.Event

  var body: some View {
    let time = ISO8601.date(event.at)

    HStack(alignment: .top, spacing: Space.sm) {
      icon.foregroundStyle(event.failed ? Palette.red : Palette.muted).frame(width: 18, height: 18)
        .accessibilityHidden(true)

      VStack(alignment: .leading, spacing: 3) {
        Text(event.title).font(.desk(.body, weight: .medium))
          .foregroundStyle(event.failed ? Palette.red : Palette.text)

        if let detail = event.detail {
          Text(detail).font(.desk(.note)).foregroundStyle(Palette.muted).lineLimit(2)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)

      VStack(alignment: .trailing, spacing: 3) {
        Text(time?.formatted(date: .omitted, time: .shortened) ?? "")
          .font(.mono(.note)).foregroundStyle(Palette.dim).help(BotTime.text(event.at))

        if let chat = event.chat {
          Button("Open chat") { app.showConversation(chat) }.cardAction()
            .accessibilityLabel("Open chat: \(event.title)")
        }
      }
    }
    .padding(.vertical, Space.sm)
  }

  @ViewBuilder private var icon: some View {
    if event.failed {
      Image(systemName: "exclamationmark.circle")
    } else {
      switch event.kind {
      case .heartbeat: BrandMark.heartbeat.image.resizable().scaledToFit()
      case .cron, .unknown: Image(systemName: "calendar.badge.clock")
      case .discord: Image("Brand-Discord").renderingMode(.template).resizable().scaledToFit()
      case .voice: Image(systemName: "waveform")
      }
    }
  }
}

struct OverviewNext: View {
  let planned: [BotOverview.Planned]
  let showCrons: () -> Void

  var body: some View {
    BotCard("Up next") {
      if planned.isEmpty {
        Text("Nothing planned. Add a cron, or turn on the heartbeat.")
          .font(.desk(.note)).foregroundStyle(Palette.muted).fixedSize(horizontal: false, vertical: true)
      }

      VStack(alignment: .leading, spacing: 0) {
        ForEach(Array(planned.enumerated()), id: \.element.id) { index, item in row(item).cardHairline(index > 0) }
      }
    } accessory: {
      Button("Crons", action: showCrons).cardAction()
    }
  }

  private func row(_ item: BotOverview.Planned) -> some View {
    let time = ISO8601.date(item.at)

    return HStack(alignment: .firstTextBaseline, spacing: Space.md) {
      Text(time?.formatted(date: .omitted, time: .shortened) ?? "").font(.mono(.note)).foregroundStyle(Palette.dim)
        .frame(width: 72, alignment: .leading)

      VStack(alignment: .leading, spacing: 3) {
        Text(item.title).font(.desk(.body, weight: .medium)).foregroundStyle(Palette.text).lineLimit(1)
        Text(time?.formatted(.relative(presentation: .named, unitsStyle: .abbreviated)) ?? "")
          .font(.desk(.note)).foregroundStyle(Palette.muted)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding(.vertical, Space.sm)
  }
}

struct OverviewConnected: View {
  @Environment(AppModel.self) private var app
  let open: (Connector) -> Void
  let showConnectors: () -> Void

  var body: some View {
    BotCard("Connected") {
      if BotPage.connectors.allSatisfy({ app.read($0).value?.connection.state == .off }) {
        VStack(alignment: .leading, spacing: Space.sm) {
          Text(NoConnectorWords.shared.note)
            .font(.desk(.note)).foregroundStyle(Palette.muted).fixedSize(horizontal: false, vertical: true)
          Button(NoConnectorWords.shared.action, action: showConnectors).buttonStyle(BoardButtonStyle())
        }
      } else {
        WrappingRow(spacing: Space.xs) {
          ForEach(BotPage.connectors.filter { app.read($0).value.map { $0.connection.state != .off } ?? false }) {
            tile($0)
          }
        }
      }
    } accessory: {
      Button("Connectors", action: showConnectors).cardAction()
    }
  }

  private func tile(_ connector: Connector) -> some View {
    let connection = app.read(connector).value?.connection

    return Button {
      open(connector)
    } label: {
      ConnectorMark(connector: connector)
        .overlay(alignment: .topTrailing) {
          if connection?.state == .error {
            Image(systemName: "exclamationmark.circle.fill").font(.system(size: 14)).foregroundStyle(Palette.red)
              .background(Palette.panel, in: .circle).offset(x: 5, y: -5)
          }
        }
    }
    .buttonStyle(.plain)
    .hint("\(connector.name): \(connection?.text ?? "")")
  }
}
