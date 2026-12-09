import SwiftUI
import UIKit
import VisorKit

struct PersonPhoto: View {
  @Environment(AppModel.self) private var app
  let name: String
  let photo: String?
  let source: AvatarSource
  var size: CGFloat = 24
  var tone: String?
  @State private var image: UIImage?

  var body: some View {
    Group {
      if let image {
        Image(uiImage: image).resizable().scaledToFill()
      } else {
        Text(Initials.of(name))
          .font(.mono(size * 0.4, weight: .semibold))
          .foregroundStyle(Palette.onAccent)
          .frame(maxWidth: .infinity, maxHeight: .infinity)
          .background(tint)
      }
    }
    .frame(width: size, height: size)
    .clipShape(.circle)
    .accessibilityHidden(true)
    .task(id: photo) { await load() }
  }

  private var tint: Color {
    if let tone { return Palette.named(tone) }

    let tints = [Palette.blue, Palette.yellow, Palette.orange, Palette.green, Palette.purple]

    return tints[abs(name.unicodeScalars.reduce(0) { $0 &+ Int($1.value) }) % tints.count]
  }

  private func load() async {
    guard let photo, let client = app.client else { return }

    image = await ServerImages.load(VisorClient.avatarPath(source, photo), from: client)
  }
}
