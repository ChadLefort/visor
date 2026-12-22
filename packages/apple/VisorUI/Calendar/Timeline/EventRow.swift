import SwiftUI
import VisorKit

struct EventRow: View {
  let event: Occurrence

  var body: some View {
    HStack(spacing: 12) {
      RoundedRectangle(cornerRadius: 2).fill(EventRow.tint(event)).frame(width: 4, height: 38)

      VStack(alignment: .leading, spacing: 2) {
        Text(event.title).foregroundStyle(Palette.text).lineLimit(2)
        Text([event.calendarName, event.location].compactMap { $0 }.joined(separator: " · "))
          .font(.caption).foregroundStyle(Palette.dim).lineLimit(1)
      }

      Spacer(minLength: 8)

      Text(event.startTime).font(.mono(12)).foregroundStyle(Palette.muted).multilineTextAlignment(.trailing)
    }
  }

  static func tint(_ event: Occurrence) -> Color {
    Palette.calendar(event.tint)
  }
}
