import SwiftUI
import VisorKit

private func isToday(_ day: Date) -> Bool { Calendar.current.isDateInToday(day) }

struct AllDayRow: View {
  let days: [Date]
  let events: CalendarDays
  let open: (Occurrence) -> Void

  var body: some View {
    let all = days.map { events.on($0).filter(\.allDay) }

    let compact = days.count > 1

    if all.contains(where: { !$0.isEmpty }) {
      HStack(alignment: .top, spacing: 2) {
        Text(compact ? "" : "all-day").font(.mono(9)).foregroundStyle(Palette.dim).lineLimit(1)
          .frame(width: HourTimeline.gutter(compact: compact) - 5, alignment: .trailing)
          .padding(.top, 3)
          .padding(.trailing, 3)

        ForEach(Array(all.enumerated()), id: \.offset) { _, dayEvents in
          VStack(spacing: 2) {
            ForEach(dayEvents.prefix(days.count == 1 ? 4 : 2)) { event in
              Button {
                open(event)
              } label: {
                Text(event.title).font(compact ? .system(size: 10, weight: .semibold) : .caption.weight(.semibold))
                  .lineLimit(1)
                  .foregroundStyle(Palette.bg)
                  .padding(.horizontal, compact ? 4 : 8)
                  .padding(.vertical, compact ? 2 : 4)
                  .frame(maxWidth: .infinity, alignment: .leading)
                  .background(EventRow.tint(event), in: .rect(cornerRadius: compact ? 4 : 6))
              }
              .buttonStyle(.plain)
              .accessibilityLabel("\(event.title), all day")
            }
          }
          .frame(maxWidth: .infinity)
        }
      }
      .padding(.vertical, 6)
    }
  }
}

struct HourTimeline: View {
  static func gutter(compact: Bool) -> CGFloat { compact ? 28 : 40 }

  private static let laneLeast: CGFloat = 64

  let days: [Date]
  let events: CalendarDays
  let hour: CGFloat
  let compact: Bool
  var ghosted = false
  let open: (Occurrence) -> Void
  @State private var position = ScrollPosition()

  var body: some View {
    ScrollView {
      GeometryReader { geometry in
        let gutter = Self.gutter(compact: compact)
        let column = (geometry.size.width - gutter) / CGFloat(days.count)

        ZStack(alignment: .topLeading) {
          ForEach(Array(days.enumerated()), id: \.offset) { index, day in
            if isToday(day), days.count > 1 {
              Rectangle().fill(Palette.accent.opacity(0.06)).frame(width: column, height: hour * 24)
                .offset(x: gutter + CGFloat(index) * column)
            }

            if index > 0 {
              Rectangle().fill(Palette.borderSubtle.opacity(0.6)).frame(width: 1, height: hour * 24)
                .offset(x: gutter + CGFloat(index) * column)
            }
          }

          ForEach(0..<24, id: \.self) { hour in
            Rectangle().fill(Palette.borderSubtle).frame(height: 1)
              .offset(x: gutter, y: CGFloat(hour) * self.hour)
              .frame(width: geometry.size.width - gutter)

            Text(Self.label(hour)).font(.mono(compact ? 9 : 10)).foregroundStyle(Palette.dim)
              .frame(width: gutter - 5, height: 12, alignment: .trailing)
              .offset(y: CGFloat(hour) * self.hour - 6)
              .opacity(hour == 0 ? 0 : 1)
          }

          ForEach(Array(days.enumerated()), id: \.offset) { index, day in
            let placed = blocks(on: day)

            ForEach(placed, id: \.event.id) { block in
              let lane = column / CGFloat(block.of)
              let stepped = compact || lane < Self.laneLeast
              let indent = CGFloat(block.lane) * (stepped ? 8 : lane)
              let width = stepped ? column - indent : lane

              Button {
                open(block.event)
              } label: {
                if ghosted {
                  EventBlock(event: block.event, compact: compact)
                    .ghost(index, label: index == 0 ? "Loading the calendar" : nil)
                } else {
                  EventBlock(event: block.event, compact: compact)
                }
              }
              .buttonStyle(.plain)
              .frame(width: max(width - 2, 4), height: max(block.height - 2, 20))
              .offset(x: gutter + CGFloat(index) * column + indent + 1, y: block.top)
            }

            if isToday(day) {
              let now = Self.offset(of: .now, from: day, hour: hour)
              let left = gutter + CGFloat(index) * column

              Rectangle().fill(Palette.red).frame(width: column, height: 2)
                .offset(x: left, y: now - 1)
                .accessibilityHidden(true)
              Circle().fill(Palette.red).frame(width: 8, height: 8)
                .offset(x: left - 4, y: now - 4)
                .accessibilityHidden(true)
            }
          }
        }
      }
      .frame(height: hour * 24)
    }
    .scrollPosition($position)
    .scrollEdgeFades()
    .onAppear { position.scrollTo(y: CGFloat(firstHour) * hour - 10) }
  }

  private var firstHour: Int {
    let calendar = Calendar.current

    if days.contains(where: isToday) { return max(calendar.component(.hour, from: .now) - 1, 0) }

    let starts = days.flatMap { events.on($0) }.filter { !$0.allDay }
      .map { event in
        days.contains { calendar.isDate($0, inSameDayAs: event.start) }
          ? calendar.component(.hour, from: event.start) : 0
      }

    return min(starts.min() ?? 8, 8)
  }

  private struct Block {
    let event: Occurrence
    let top: CGFloat
    let height: CGFloat
    let lane: Int
    let of: Int
  }

  private func blocks(on day: Date) -> [Block] {
    let end = Calendar.current.date(byAdding: .day, value: 1, to: day) ?? day
    let timed = events.on(day).filter { !$0.allDay }
    let spans = timed.map { DateInterval(start: max($0.start, day), end: max(min($0.end, end), max($0.start, day))) }
    let lanes = CalendarScope.lanes(spans)

    return timed.indices.map { index in
      let top = Self.offset(of: spans[index].start, from: day, hour: hour)
      let bottom = Self.offset(of: spans[index].end, from: day, hour: hour)

      return Block(event: timed[index], top: top, height: bottom - top, lane: lanes[index].lane, of: lanes[index].of)
    }
  }

  private static func offset(of date: Date, from day: Date, hour: CGFloat) -> CGFloat {
    CGFloat(date.timeIntervalSince(day) / 3600) * hour
  }

  private static func label(_ hour: Int) -> String {
    let twelve = hour % 12 == 0 ? 12 : hour % 12

    return "\(twelve)\(hour < 12 ? "a" : "p")"
  }
}

private struct EventBlock: View {
  let event: Occurrence
  let compact: Bool

  var body: some View {
    let tint = EventRow.tint(event)

    Group {
      if compact {
        title.lineLimit(nil)
      } else {
        ViewThatFits(in: .vertical) {
          VStack(alignment: .leading, spacing: 1) {
            title
            detail
          }
          .lineLimit(2)

          ViewThatFits(in: .horizontal) {
            HStack(spacing: 6) {
              title.fixedSize()
              detail.fixedSize()
            }

            title
          }
          .lineLimit(1)
        }
      }
    }
    .padding(.leading, compact ? 5 : 9)
    .padding(.trailing, compact ? 2 : 6)
    .padding(.vertical, compact ? 2 : 3)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .background(tint.opacity(0.24), in: .rect(cornerRadius: compact ? 4 : 8))
    .background(Palette.bg, in: .rect(cornerRadius: compact ? 4 : 8))
    .overlay {
      RoundedRectangle(cornerRadius: compact ? 4 : 8).strokeBorder(Palette.bg, lineWidth: compact ? 1 : 0)
    }
    .overlay(alignment: .leading) { Rectangle().fill(tint).frame(width: compact ? 2 : 3) }
    .clipShape(.rect(cornerRadius: compact ? 4 : 8))
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("\(event.title), \(event.startTime)")
  }

  private var title: some View {
    Text(event.title).font(compact ? .system(size: 11, weight: .semibold) : .subheadline.weight(.semibold))
      .foregroundStyle(Palette.text)
  }

  private var detail: some View {
    Text([event.startTime, event.location].compactMap { $0 }.joined(separator: " · "))
      .font(.caption).foregroundStyle(Palette.muted)
  }
}
