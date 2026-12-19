import AppKit
import SwiftUI

// oxlint-disable-next-line visor/comments -- SwiftUI's macOS DatePicker always draws AppKit's bezel
/// SwiftUI's DatePicker always draws AppKit's bezel and dark fill, so this hosts a borderless NSDatePicker.
struct ClockField: View {
  let label: String
  @Binding var time: Date

  var body: some View {
    // oxlint-disable-next-line visor/comments -- NSDatePicker intrinsic width includes an undrawn stepper
    // AppKit's intrinsic width leaves room for a stepper this style doesn't draw, so the field takes its own width
    // and centres the time in it.
    ClockPicker(time: $time)
      .frame(width: 64, height: 32)
      .padding(.horizontal, 6)
      .background(.black.opacity(0.22), in: .rect(cornerRadius: 10))
      .overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(Palette.text.opacity(0.06)) }
      .accessibilityLabel(label)
  }
}

private struct ClockPicker: NSViewRepresentable {
  @Binding var time: Date

  func makeNSView(context: Context) -> NSDatePicker {
    let picker = NSDatePicker()

    picker.datePickerStyle = .textField
    picker.datePickerElements = .hourMinute
    picker.alignment = .center
    picker.isBezeled = false
    picker.isBordered = false
    picker.drawsBackground = false
    picker.font = .systemFont(ofSize: 13.5).withMonospacedDigits
    picker.textColor = NSColor(Palette.text)
    picker.target = context.coordinator
    picker.action = #selector(Coordinator.changed(_:))

    return picker
  }

  func updateNSView(_ picker: NSDatePicker, context: Context) {
    context.coordinator.time = $time

    if picker.dateValue != time { picker.dateValue = time }
  }

  func makeCoordinator() -> Coordinator { Coordinator(time: $time) }

  final class Coordinator: NSObject {
    var time: Binding<Date>

    init(time: Binding<Date>) { self.time = time }

    @objc func changed(_ picker: NSDatePicker) { time.wrappedValue = picker.dateValue }
  }
}

extension NSFont {
  fileprivate var withMonospacedDigits: NSFont {
    let descriptor = fontDescriptor.addingAttributes([
      .featureSettings: [
        [
          NSFontDescriptor.FeatureKey.typeIdentifier: kNumberSpacingType,
          NSFontDescriptor.FeatureKey.selectorIdentifier: kMonospacedNumbersSelector,
        ]
      ]
    ])

    return NSFont(descriptor: descriptor, size: pointSize) ?? self
  }
}
