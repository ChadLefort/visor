import SwiftUI

struct FoldChevron: View {
  let open: Bool

  var body: some View {
    Image(systemName: "chevron.right").font(.system(size: 11, weight: .semibold))
      .rotationEffect(.degrees(open ? 90 : 0))
      .accessibilityHidden(true)
  }
}
