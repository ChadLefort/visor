import SwiftUI

struct WeekdayPicker: View {
  @Binding var days: Set<Int>

  var body: some View {
    HStack(spacing: 6) {
      ForEach(order, id: \.self) { day in
        let on = days.contains(day)

        Button {
          if on { days.remove(day) } else { days.insert(day) }
        } label: {
          Text(symbols[day])
            .font(.subheadline.weight(.semibold))
            .frame(maxWidth: .infinity, minHeight: 36)
            .foregroundStyle(on ? Palette.onAccent : Palette.text)
            .background(on ? Palette.accent : Palette.panelLight, in: .circle)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Calendar.current.weekdaySymbols[day])
        .accessibilityAddTraits(on ? .isSelected : [])
      }
    }
  }

  private var symbols: [String] { Calendar.current.veryShortWeekdaySymbols }

  private var order: [Int] {
    let first = Calendar.current.firstWeekday - 1

    return (0..<7).map { (first + $0) % 7 }
  }
}
