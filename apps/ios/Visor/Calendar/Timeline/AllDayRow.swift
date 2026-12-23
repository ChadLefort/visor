import SwiftUI
import VisorKit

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
