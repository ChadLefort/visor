import SwiftUI

struct CountHeading<Mark: View>: View {
  let title: String
  let count: Int
  let counting: String
  @ViewBuilder let mark: () -> Mark

  var body: some View {
    HStack(spacing: 8) {
      HeadingWords(title: title, count: count)
      mark()
      Spacer(minLength: 0)
    }
    .font(.subheadline.weight(.semibold))
    .foregroundStyle(Palette.muted)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("\(title), \(count) \(counting)")
    .accessibilityAddTraits(.isHeader)
  }
}

extension CountHeading where Mark == EmptyView {
  init(title: String, count: Int, counting: String) {
    self.init(title: title, count: count, counting: counting) { EmptyView() }
  }
}

struct HeadingWords: View {
  let title: String
  let count: Int

  var body: some View {
    Text(title).lineLimit(1)
    Text(count, format: .number).fontWeight(.regular).foregroundStyle(Palette.dim).monospacedDigit()
  }
}
