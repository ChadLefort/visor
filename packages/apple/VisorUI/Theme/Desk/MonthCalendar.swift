#if os(macOS)
  import SwiftUI
  import VisorKit

  struct MonthCalendar: View {
    @Binding var selection: Date
    let earliest: Date?
    let picked: () -> Void
    @Environment(\.vimKeys) private var vim
    @Environment(\.accessibilityReduceMotion) private var still
    @State private var picker: MonthPicker
    @State private var forward = true
    @State private var keyed = false
    @FocusState private var focused: Bool

    init(selection: Binding<Date>, earliest: Date? = nil, picked: @escaping () -> Void = {}) {
      _selection = selection
      self.earliest = earliest
      self.picked = picked
      _picker = State(initialValue: MonthPicker(on: selection.wrappedValue, earliest: earliest, calendar: .desk))
    }

    var body: some View {
      VStack(spacing: Space.xs) {
        header
        weekdays

        weeks
          .id(picker.month.start)
          .transition(still ? .opacity : .push(from: forward ? .trailing : .leading))
      }
      .clipped()
      .padding(.horizontal, Space.sm)
      .padding(.top, Space.sm)
      .padding(.bottom, Space.xs)
      .focusable()
      .focusEffectDisabled()
      .focused($focused)
      .onAppear { focused = true }
      .onKeyPress(phases: [.down, .repeat], action: handle)
      .accessibilityElement(children: .contain)
      .accessibilityLabel("Calendar")
    }

    private var header: some View {
      HStack(spacing: 0) {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
          Text(picker.month.start.formatted(.dateTime.month(.wide))).foregroundStyle(Palette.text)
          Text(picker.month.start.formatted(.dateTime.year())).foregroundStyle(Palette.dim)
        }
        .font(.desk(.heading, weight: .semibold))
        .lineLimit(1)
        .fixedSize()
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)

        Spacer(minLength: Space.xs)

        Button {
          show { $0.go(to: .now) }
        } label: {
          Text("Today").font(.desk(.note, weight: .medium)).padding(.horizontal, Space.xs).frame(
            height: ControlHeight.regular)
        }

        Group {
          Button("Previous month", systemImage: "chevron.left") { show { $0.turn(months: -1) } }
            .disabled(!picker.canTurnBack)
          Button("Next month", systemImage: "chevron.right") { show { $0.turn(months: 1) } }
        }
        .labelStyle(QuietIconLabel())
        .font(.desk(.note, weight: .semibold))
      }
      .buttonStyle(QuietButtonStyle())
      .padding(.leading, Space.xs)
    }

    private var weekdays: some View {
      HStack(spacing: 0) {
        ForEach(Array(CalendarScope.weekdays(calendar: .desk).enumerated()), id: \.offset) { _, name in
          Text(name)
            .font(.desk(.note, weight: .medium))
            .foregroundStyle(Palette.dim)
            .frame(maxWidth: .infinity)
        }
      }
      .accessibilityHidden(true)
    }

    private var weeks: some View {
      VStack(spacing: 2) {
        ForEach(picker.weeks, id: \.first) { week in
          HStack(spacing: 0) {
            ForEach(week, id: \.self) { day in
              MonthCalendarDay(
                day: day, chosen: Calendar.desk.isDate(day, inSameDayAs: selection),
                outside: !picker.month.holds(day), ringed: keyed && day == picker.day
              ) {
                choose(day)
              }
              .disabled(!picker.allows(day))
            }
          }
        }
      }
    }

    private func choose(_ day: Date) {
      selection = picker.picking(day, at: selection)
      picked()
    }

    private func show(_ change: (inout MonthPicker) -> Void) {
      var next = picker

      change(&next)
      forward = next.day >= picker.day
      withAnimation(DeskMotion.enter) { picker = next }
    }

    private func handle(_ press: KeyPress) -> KeyPress.Result {
      guard press.modifiers.isDisjoint(with: [.command, .control, .option]) else { return .ignored }

      let step: ((inout MonthPicker) -> Void)? =
        switch press.key {
        case .leftArrow: { $0.move(days: -1) }
        case .rightArrow: { $0.move(days: 1) }
        case .upArrow: { $0.move(days: -7) }
        case .downArrow: { $0.move(days: 7) }
        case .pageUp: { $0.turn(months: -1) }
        case .pageDown: { $0.turn(months: 1) }
        default: vim?.on == true ? vimStep(press.characters) : nil
        }

      if let step {
        keyed = true
        show(step)

        return .handled
      }

      guard press.key == .return || press.key == .space else { return .ignored }

      choose(picker.day)

      return .handled
    }

    private func vimStep(_ key: String) -> ((inout MonthPicker) -> Void)? {
      switch key {
      case "h": { $0.move(days: -1) }
      case "l": { $0.move(days: 1) }
      case "k": { $0.move(days: -7) }
      case "j": { $0.move(days: 7) }
      case "H": { $0.turn(months: -1) }
      case "L": { $0.turn(months: 1) }
      default: nil
      }
    }
  }

  private struct MonthCalendarDay: View {
    let day: Date
    let chosen: Bool
    let outside: Bool
    let ringed: Bool
    let action: () -> Void
    @Environment(\.isEnabled) private var enabled
    @State private var hovering = false

    private var today: Bool { Calendar.desk.isDateInToday(day) }

    var body: some View {
      Button(action: action) {
        Text(day.formatted(.dateTime.day()))
          .font(.desk(.body, weight: chosen || today ? .semibold : .regular).monospacedDigit())
          .foregroundStyle(chosen ? Palette.onAccent : today ? Palette.accent : outside ? Palette.dim : Palette.text)
          .frame(width: 34, height: 34)
          .background { Circle().fill(chosen ? Palette.accent : Palette.text.opacity(hovering ? 0.1 : 0)) }
          .overlay { if today, !chosen { Circle().strokeBorder(Palette.accent.opacity(0.45)) } }
          .vimFocusRing(ringed, in: Circle())
          .frame(maxWidth: .infinity)
          .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .opacity(!enabled ? 0.35 : outside && !chosen ? 0.7 : 1)
      .onHover { hovering = $0 && enabled }
      .animation(DeskMotion.hover, value: hovering)
      .accessibilityLabel(day.formatted(date: .complete, time: .omitted))
      .accessibilityAddTraits(chosen ? .isSelected : [])
    }
  }

  extension Calendar {
    static var desk: Calendar {
      var calendar = Calendar.current

      calendar.firstWeekday = 2

      return calendar
    }
  }
#endif
