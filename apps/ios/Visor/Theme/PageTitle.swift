import SwiftUI
import UIKit

extension View {
  func pageTitle(_ title: String, subtitle: String? = nil) -> some View {
    navigationTitle(title)
      .toolbar(removing: .title)
      .toolbar {
        ToolbarItem(placement: .topBarLeading) {
          VStack(alignment: .leading, spacing: 0) {
            Text(title).font(.mono(17, weight: .semibold)).foregroundStyle(Palette.text)

            if let subtitle, !subtitle.isEmpty {
              Text(subtitle).font(.caption).foregroundStyle(Palette.dim)
            }
          }
          .lineLimit(1)
          .frame(width: PageTitleWidth.of(title, subtitle), alignment: .leading)
          .accessibilityElement(children: .combine)
          .accessibilityAddTraits(.isHeader)
        }
        .sharedBackgroundVisibility(.hidden)
      }
  }
}

// oxlint-disable-next-line visor/comments
// A leading toolbar item gets only the width it asks for, and a Text in one asks for almost none, so the
// title measures itself, up to what leaves room for the bar's buttons.
private enum PageTitleWidth {
  static let most: CGFloat = 220

  static func of(_ title: String, _ subtitle: String?) -> CGFloat {
    let mono = UIFont(name: Fonts.monoFace, size: 17) ?? .systemFont(ofSize: 17, weight: .semibold)
    let titleFont = UIFontMetrics(forTextStyle: .headline).scaledFont(for: mono)
    let captionFont = UIFont.preferredFont(forTextStyle: .caption1)
    let widths = [
      (title as NSString).size(withAttributes: [.font: titleFont]).width,
      ((subtitle ?? "") as NSString).size(withAttributes: [.font: captionFont]).width,
    ]

    return min((widths.max() ?? 0).rounded(.up) + 4, most)
  }
}
