import SwiftUI

struct MascotEmptyState: View {
  struct Action {
    let label: String
    var symbol: String?
    let run: () -> Void
  }

  let title: String
  let message: String
  var primary: Action?
  var link: Action?

  var body: some View {
    VStack(spacing: 12) {
      MascotMark().frame(width: 96, height: 96).accessibilityHidden(true)

      VStack(spacing: 6) {
        Text(title).font(.title3.weight(.semibold)).foregroundStyle(Palette.text)

        Text(message)
          .font(.subheadline)
          .foregroundStyle(Palette.muted)
          .multilineTextAlignment(.center)
      }

      if let primary {
        Button(action: primary.run) {
          HStack(spacing: 6) {
            if let symbol = primary.symbol { Image(systemName: symbol).accessibilityHidden(true) }
            Text(primary.label)
          }
        }
        .fontWeight(.semibold)
        .buttonStyle(.glassProminent)
        .tint(Palette.accent)
        .padding(.top, 8)
      }

      if let link {
        Button(action: link.run) {
          HStack(spacing: 4) {
            Text(link.label)
            Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).accessibilityHidden(true)
          }
          .font(.subheadline.weight(.medium))
        }
        .foregroundStyle(Palette.accent)
        .padding(.top, 4)
      }
    }
    .padding(.horizontal, 32)
  }
}
