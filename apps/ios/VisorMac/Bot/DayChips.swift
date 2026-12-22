import SwiftUI

struct DayChips: View {
  @Binding var days: Set<Int>
  private static let order = [1, 2, 3, 4, 5, 6, 0]

  var body: some View {
    let labels = Calendar.current.shortWeekdaySymbols

    HStack(spacing: Space.xxs) {
      ForEach(Self.order, id: \.self) { day in
        let on = days.contains(day)

        Button {
          if on { days.remove(day) } else { days.insert(day) }
        } label: {
          Text(labels[day])
            .font(.system(size: 12, weight: .medium))
            .frame(maxWidth: .infinity, minHeight: 28)
            .foregroundStyle(on ? Palette.text : Palette.muted)
            .background(on ? Palette.accentSoft : Palette.bg, in: .rect(cornerRadius: 7, style: .continuous))
            .overlay {
              RoundedRectangle(cornerRadius: 7, style: .continuous).strokeBorder(on ? Palette.accent : Palette.border)
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Calendar.current.weekdaySymbols[day])
        .accessibilityAddTraits(on ? .isSelected : [])
      }
    }
  }
}
