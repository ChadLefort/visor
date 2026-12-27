import SwiftUI
import VisorKit

struct DayTimeline: View {
  private static let names: CGFloat = 168
  private static let least: CGFloat = 640
  private static let label: CGFloat = 18

  let day: BotDay
  var named = true
  @State private var width: CGFloat = 0

  var body: some View {
    if let scale = DayScale(day) {
      TimelineView(.everyMinute) { context in
        let beside = named && width >= Self.least
        let lead = beside ? Self.names + Space.md : 0
        let now = scale.place(context.date)

        VStack(alignment: .leading, spacing: Space.xxs) {
          DayLabels(places: now.map { [$0: context.date.formatted(date: .omitted, time: .shortened)] } ?? [:])
            .foregroundStyle(Palette.text)
            .padding(.leading, lead)

          VStack(alignment: .leading, spacing: beside || !named ? Space.xs : Space.sm) {
            ForEach(day.rows) { row($0, scale: scale, beside: beside) }
          }
          .overlay {
            if beside || !named { DayNow(place: now).padding(.leading, lead) }
          }

          DayLabels(places: scale.ticks, leading: true).foregroundStyle(Palette.dim).padding(.leading, lead)
        }
      }
      .onGeometryChange(for: CGFloat.self, of: \.size.width) { width = $0 }
    }
  }

  @ViewBuilder private func row(_ row: BotDay.Row, scale: DayScale, beside: Bool) -> some View {
    let name = Text(row.name).font(.desk(.body)).foregroundStyle(Palette.muted).lineLimit(1)
      .accessibilityHidden(true)
    let marks = DayMarks(row: row, scale: scale)

    if beside {
      HStack(spacing: Space.md) {
        name.frame(width: Self.names, alignment: .leading)
        marks
      }
      .frame(minHeight: 28)
    } else {
      VStack(alignment: .leading, spacing: Space.xxs) {
        if named { name }
        marks
      }
    }
  }
}

private struct DayScale {
  private static let hour: TimeInterval = 3600
  private static let mostTicks = 6
  private static let lastTickRoom = 1.5

  let start: Date
  let length: TimeInterval

  init?(_ day: BotDay) {
    guard let start = ISO8601.date(day.start), let end = ISO8601.date(day.end), end > start else { return nil }

    self.start = start
    length = end.timeIntervalSince(start)
  }

  var slot: Double { Double(BotMark.slotMinutes) * 60 / length }

  func place(_ date: Date) -> Double? {
    let place = date.timeIntervalSince(start) / length

    return (0...1).contains(place) ? place : nil
  }

  var ticks: [Double: String] {
    let step = max(1, (length / Self.hour / Double(Self.mostTicks)).rounded(.up)) * Self.hour
    let times = stride(from: 0, through: length - Self.hour * Self.lastTickRoom, by: step)

    return Dictionary(
      uniqueKeysWithValues: times.map { ($0 / length, start.addingTimeInterval($0).formatted(.dateTime.hour())) })
  }
}

private struct DayLabels: View {
  let places: [Double: String]
  var leading = false

  var body: some View {
    GeometryReader { proxy in
      ForEach(places.sorted { $0.key < $1.key }, id: \.key) { place, text in
        Text(text).font(.desk(.caption, weight: leading ? .regular : .medium)).fixedSize()
          .alignmentGuide(.leading) { leading ? 0 : $0.width / 2 }
          .frame(width: 0, alignment: .leading)
          .offset(x: proxy.size.width * place)
      }
    }
    .frame(height: 18)
    .accessibilityHidden(true)
  }
}

private struct DayNow: View {
  let place: Double?

  var body: some View {
    GeometryReader { proxy in
      if let place { Rectangle().fill(Palette.text).frame(width: 1).offset(x: proxy.size.width * place) }
    }
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }
}

private struct DayMarks: View {
  let row: BotDay.Row
  let scale: DayScale

  var body: some View {
    GeometryReader { proxy in
      let mark = max(4, proxy.size.width * scale.slot - 3)

      Rectangle().fill(Palette.borderSubtle).frame(height: 1).frame(maxHeight: .infinity)

      ForEach(row.marks, id: \.at) { item in
        if let place = ISO8601.date(item.at).flatMap(scale.place) {
          DaySwatch(state: item.state).frame(width: mark).offset(x: proxy.size.width * place).help(title(item))
        }
      }
    }
    .frame(height: 14)
    .accessibilityElement()
    .accessibilityLabel(row.summary)
  }

  private func title(_ mark: BotMark) -> String {
    let time = ISO8601.date(mark.at)?.formatted(date: .omitted, time: .shortened) ?? ""

    return "\(time): \(mark.state.label)\(mark.count > 1 ? ", \(mark.count) times" : "")"
  }
}

struct DaySwatch: View {
  let state: BotMark.State

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 3)

    switch state {
    case .done: shape.fill(Palette.accent)
    case .quiet: shape.fill(Palette.panel.mix(with: Palette.accent, by: 0.38))
    case .held, .missed: shape.fill(Palette.yellow)
    case .failed: shape.fill(Palette.red)
    case .planned, .unknown: shape.fill(Palette.panel).strokeBorder(Palette.borderStrong)
    }
  }
}

struct DayLegend: View {
  let states: [BotMark.State]

  var body: some View {
    WrappingRow(spacing: Space.md, lineSpacing: Space.xxs) {
      ForEach(states, id: \.self) { state in
        HStack(spacing: Space.xs) {
          DaySwatch(state: state).frame(width: 12, height: 12)
          Text(state.label)
        }
      }
    }
    .font(.desk(.body))
    .foregroundStyle(Palette.muted)
    .accessibilityHidden(true)
  }
}
