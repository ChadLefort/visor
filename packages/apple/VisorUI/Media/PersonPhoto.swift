import SwiftUI
import VisorKit

struct PersonPhoto: View {
  @Environment(AppModel.self) private var app
  let name: String
  let photo: String?
  let source: AvatarSource
  var size: CGFloat = 24
  var tone: String?
  @State private var image: PlatformImage?

  var body: some View {
    Group {
      if let image {
        Image(platform: image).resizable().scaledToFill()
      } else {
        Text(Initials.of(name))
          .font(initialsFont)
          .foregroundStyle(neutral ? Palette.text : Palette.onAccent)
          .frame(maxWidth: .infinity, maxHeight: .infinity)
          .background(neutral ? Palette.panelLight : tint)
      }
    }
    .frame(width: size, height: size)
    .clipShape(.circle)
    .accessibilityHidden(true)
    .task(id: photo) { await load() }
  }

  private var neutral: Bool {
    #if os(macOS)
      source == .github
    #else
      false
    #endif
  }

  private var initialsFont: Font {
    neutral ? .system(size: size * 5 / 12, weight: .semibold) : .mono(size * 0.4, weight: .semibold)
  }

  private var tint: Color {
    if let tone { return Palette.named(tone) }

    let tints = [Palette.blue, Palette.yellow, Palette.orange, Palette.green, Palette.purple]

    return tints[abs(name.unicodeScalars.reduce(0) { $0 &+ Int($1.value) }) % tints.count]
  }

  private func load() async {
    guard let photo, let client = app.client else {
      image = nil
      return
    }

    let loaded = await ServerImages.load(VisorClient.avatarPath(source, photo), from: client)

    if !Task.isCancelled { image = loaded }
  }
}
