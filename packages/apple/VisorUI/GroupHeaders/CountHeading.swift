#if os(iOS)
  import SwiftUI

  struct CountHeading<Mark: View>: View {
    let title: String
    let count: Int
    let counting: String
    @ViewBuilder let mark: () -> Mark

    var body: some View {
      HStack(spacing: 8) {
        mark()
        Text(title).lineLimit(1)
        Text("\(count)").font(.caption.weight(.semibold)).padding(.horizontal, 7).padding(.vertical, 2)
          .background(Palette.panelLight, in: .capsule)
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
#endif
