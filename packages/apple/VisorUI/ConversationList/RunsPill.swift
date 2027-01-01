import SwiftUI
import VisorKit

struct NestLine: View {
  let first: Bool
  let last: Bool

  var body: some View {
    LinearGradient(
      stops: [
        .init(color: Palette.borderStrong.opacity(first ? 0 : 1), location: 0),
        .init(color: Palette.borderStrong, location: 0.5),
        .init(color: Palette.borderStrong.opacity(last ? 0 : 1), location: 1),
      ], startPoint: .top, endPoint: .bottom
    )
    .frame(width: 1)
  }
}

struct RunsPill: View {
  private static let dots = 5

  let marks: [RunStanding]
  let open: Bool
  let toggle: () -> Void

  var body: some View {
    let label = marks.count == 1 ? "1 run" : "\(marks.count) runs"

    Button(action: toggle) {
      HStack(spacing: Space.xxs) {
        if marks.count <= Self.dots {
          ForEach(Array(marks.enumerated()), id: \.offset) { _, mark in
            Circle().fill(mark.dot).frame(width: 7, height: 7)
          }
        } else {
          Image(systemName: "arrow.triangle.branch").font(.system(size: 10, weight: .medium))
          Text(marks.count, format: .number).font(.mono(13, weight: .medium))
        }

        FoldChevron(open: open)
      }
      .foregroundStyle(Palette.muted)
      .padding(.horizontal, Look.padding)
      .frame(height: Look.height)
      .background(Palette.text.opacity(0.08), in: .capsule)
      .frame(minHeight: Look.reach)
      .contentShape(.rect)
    }
    #if os(macOS)
      .buttonStyle(RowButtonStyle())
    #else
      .buttonStyle(.plain)
    #endif
    .hint(open ? "Hide \(label)" : "Show \(label)")
    .accessibilityLabel(label)
    .accessibilityValue(open ? "Expanded" : "Collapsed")
  }

  private enum Look {
    #if os(macOS)
      static let padding: CGFloat = 7
      static let height: CGFloat = 20
      static let reach = height
    #else
      static let padding: CGFloat = 9
      static let height: CGFloat = 26
      static let reach: CGFloat = 44
    #endif
  }
}

extension RunStanding {
  fileprivate var dot: Color {
    status == .running ? Palette.accent : StatusIcon(mark: self).color
  }
}

extension StatusIcon {
  init(mark: RunStanding) { self.init(status: mark.status, question: mark.asks, unseen: mark.done) }
}
