import SwiftUI
import UIKit
import VisorKit

extension Palette {
  /// A work stage's colour, as the web's tokens give them, shared by Jira's lanes and pull requests.
  static func stage(_ stage: String) -> Color { named(PaletteKeys.stage(stage)) }

  /// A check's or run's colour.
  static func check(_ state: GithubCheckState) -> Color {
    switch state {
    case .failed: red
    case .running: yellow
    case .passed: green
    case .neutral, .none: dim
    }
  }
}

/// A status in its stage's colour, a dot before its name, drawn the same for a Jira lane and a pull
/// request so either reads beside the other.
struct StagePill: View {
  let label: String
  let stage: String
  var chevron = false

  var body: some View {
    HStack(spacing: 6) {
      Circle().fill(Palette.stage(stage)).frame(width: 8, height: 8)
      Text(label).lineLimit(1)
      if chevron { Image(systemName: "chevron.down").font(.caption2.weight(.semibold)) }
    }
    .font(.subheadline.weight(.medium))
    .padding(.horizontal, 10)
    .padding(.vertical, 5)
    .stageColors(stage)
  }
}

extension View {
  /// A stage's label colours: its colour lifted toward the text on a faint capsule of it.
  func stageColors(_ stage: String) -> some View {
    foregroundStyle(Palette.stage(stage).mix(with: Palette.text, by: 0.3))
      .background(Palette.stage(stage).opacity(0.14), in: .capsule)
  }
}

/// A check's state as one mark: a cross, a spinner-like dot, a tick, or a dash.
struct CheckMark: View {
  let state: GithubCheckState
  var size: CGFloat = 15

  var body: some View {
    Image(systemName: symbol)
      .font(.system(size: size, weight: .semibold))
      .foregroundStyle(Palette.check(state))
      .frame(width: size + 5)
      .accessibilityLabel(state.label)
  }

  private var symbol: String {
    switch state {
    case .failed: "xmark.circle.fill"
    case .running: "circle.dotted"
    case .passed: "checkmark.circle.fill"
    case .neutral: "minus.circle"
    case .none: "circle"
    }
  }
}

/// Someone's photo, which the server fetches from Jira or GitHub through the signed-in session, or
/// their initials while it loads or when there's none.
struct PersonPhoto: View {
  @Environment(AppModel.self) private var app
  let name: String
  /// The photo's address at Jira or GitHub, if it has one.
  let photo: String?
  let source: AvatarSource
  var size: CGFloat = 24
  /// The theme colour the server gave their monogram, instead of one worked out from their name.
  var tone: String?
  @State private var image: UIImage?

  private static let cache = NSCache<NSString, UIImage>()

  var body: some View {
    Group {
      if let image {
        Image(uiImage: image).resizable().scaledToFill()
      } else {
        Text(initials)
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

  private var initials: String {
    name.split(separator: " ").prefix(2).compactMap(\.first).map(String.init).joined().uppercased()
  }

  // A steady colour per person, so the same initials always read the same.
  private var tint: Color {
    if let tone { return Palette.named(tone) }

    let tints = [Palette.blue, Palette.yellow, Palette.orange, Palette.green, Palette.purple]

    return tints[abs(name.unicodeScalars.reduce(0) { $0 &+ Int($1.value) }) % tints.count]
  }

  private func load() async {
    guard let photo, let client = app.client else { return }

    let path = VisorClient.avatarPath(source, photo)

    if let known = Self.cache.object(forKey: path as NSString) {
      image = known

      return
    }

    guard let data = try? await client.download(path), let loaded = UIImage(data: data) else { return }

    Self.cache.setObject(loaded, forKey: path as NSString)
    image = loaded
  }
}

extension Date {
  /// How long ago, in words: "3 hours ago".
  var ago: String { formatted(.relative(presentation: .named)) }
}
