import SwiftUI
import VisorKit

struct AccountAvatar: View {
  @Environment(AppModel.self) private var app
  let owner: Owner?
  var size: CGFloat = 44

  var body: some View {
    Group {
      if let photo = app.ownerPhoto {
        Image(platform: photo).resizable().scaledToFill()
      } else {
        Text(owner.map { Initials.of($0.name) } ?? "?")
          .font(.mono(size * 0.38, weight: .semibold))
          .foregroundStyle(Palette.purple)
          .frame(maxWidth: .infinity, maxHeight: .infinity)
          .background(Palette.panel.mix(with: Palette.purple, by: 0.18))
      }
    }
    .frame(width: size, height: size)
    .clipShape(.rect(cornerRadius: size * 0.24))
    .overlay(RoundedRectangle(cornerRadius: size * 0.24).stroke(Palette.borderSubtle))
    .accessibilityHidden(true)
  }
}
