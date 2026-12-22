import SwiftUI
import VisorKit

struct BoardStepper<Content: View>: View {
  let label: String
  @Binding var value: Int
  let range: ClosedRange<Int>
  let step: Int
  let content: Content

  init(
    _ label: String, value: Binding<Int>, in range: ClosedRange<Int> = .min ... .max, step: Int = 1,
    @ViewBuilder content: () -> Content
  ) {
    self.label = label
    _value = value
    self.range = range
    self.step = step
    self.content = content()
  }

  var body: some View {
    HStack(spacing: 0) {
      button("Less", symbol: "minus", to: value - step).disabled(value <= range.lowerBound)

      content
        .font(.system(size: 13.5, weight: .medium).monospacedDigit())
        .foregroundStyle(Palette.text)
        .lineLimit(1)

      button("More", symbol: "plus", to: value + step).disabled(value >= range.upperBound)
    }
    .controlGlass(in: .capsule)
    .fixedSize()
    .accessibilityElement(children: .contain)
    .accessibilityLabel(label)
  }

  private func button(_ name: String, symbol: String, to next: Int) -> some View {
    Button(name, systemImage: symbol) { value = min(max(next, range.lowerBound), range.upperBound) }
      .buttonRepeatBehavior(.enabled)
      .labelStyle(BoardStepperLabel())
      .buttonStyle(QuietButtonStyle())
  }
}

private struct BoardStepperLabel: LabelStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.icon.font(.system(size: 12, weight: .semibold)).frame(width: 36, height: ControlHeight.regular)
  }
}

struct NumberStepper: View {
  let label: String
  @Binding var value: Int
  let range: ClosedRange<Int>
  let step: Int
  let unit: String
  @FocusState private var focused: Bool

  init(_ label: String, value: Binding<Int>, in range: ClosedRange<Int> = 0 ... .max, step: Int = 1, unit: String) {
    self.label = label
    _value = value
    self.range = range
    self.step = step
    self.unit = unit
  }

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 8, style: .continuous)

    HStack(spacing: Space.sm) {
      BoardStepper(label, value: $value, in: range, step: step) {
        TextField(label, value: typed, format: .number.grouping(.never))
          .labelsHidden()
          .textFieldStyle(.plain)
          .multilineTextAlignment(.center)
          .focused($focused)
          .frame(width: 48, height: ControlHeight.small)
          .background(Palette.text.opacity(focused ? 0.1 : 0), in: shape)
          .vimFieldChrome(focused: focused, in: shape)
      }

      Text(unit).font(.system(size: 13.5)).foregroundStyle(Palette.muted)
    }
  }

  private var typed: Binding<Int> {
    Binding(get: { value }, set: { value = min(max($0, range.lowerBound), range.upperBound) })
  }
}
