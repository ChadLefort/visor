import SwiftUI
import VisorKit

struct LinkingHeader: View {
  var body: some View {
    HStack(spacing: Space.xs) {
      Text(Linking.words.title)
      HelpLink(destination: Linking.help.url)
        .controlSize(.mini)
        .accessibilityLabel(Linking.help.label)
        .help(Linking.help.label)
    }
  }
}
