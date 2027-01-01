import SwiftUI
import VisorKit

struct RunRowLabel: View {
  let mark: RunStanding
  let title: String
  let provider: String?

  var body: some View {
    HStack(spacing: 10) {
      StatusIcon(mark: mark)
      Text(title).foregroundStyle(Palette.text).lineLimit(1)
      Spacer(minLength: 0)
      if let provider { ProviderMark(provider: provider, size: 15) }
    }
  }
}
