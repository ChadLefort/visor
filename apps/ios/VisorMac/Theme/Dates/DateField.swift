import SwiftUI
import VisorKit

struct DateField: View {
  let label: String
  @Binding var date: Date
  var showsTime = true
  var earliest: Date?
  @State private var choosing = false

  private var text: String {
    let day = Date.FormatStyle.dateTime.weekday(.abbreviated).month(.abbreviated).day()

    return date.formatted(Calendar.desk.isDate(date, equalTo: .now, toGranularity: .year) ? day : day.year())
  }

  var body: some View {
    HStack(spacing: Space.xs) {
      Button {
        choosing = true
      } label: {
        Text(text).font(.system(size: 13.5).monospacedDigit()).foregroundStyle(Palette.text)
          .padding(.horizontal, Space.sm)
          .compactField(border: choosing ? Palette.accent : nil)
      }
      .buttonStyle(.plain)
      .vimKeyboardRing(radius: 10)
      .accessibilityLabel("\(label), \(text)")
      .anchoredPopover(isPresented: $choosing, arrowEdge: .bottom) {
        PopoverPanel { MonthCalendar(selection: $date, earliest: earliest) { choosing = false } }
      }

      if showsTime { ClockField(label: "\(label) time", time: $date) }
    }
    .fixedSize()
  }
}
