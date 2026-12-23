import SwiftUI

struct HomeEyeSize {
  private static let most: CGFloat = 228
  private static let least: CGFloat = 96
  private static let share: CGFloat = 0.4
  private static let raised: CGFloat = 56 / 228

  let size: CGFloat
  let lift: CGFloat

  init(room: CGFloat, now: CGFloat, width: CGFloat) {
    let fit = min(Self.most, max(Self.least, min(room, width * Self.share)))

    size = (fit / 4).rounded(.down) * 4
    lift = max(0, min(size * Self.raised, (now - size) / 2)).rounded()
  }
}

@Observable
final class HomeScene {
  fileprivate(set) var greeting: CGRect?
}

extension View {
  func homeGreeting(in scene: HomeScene) -> some View {
    onGeometryChange(for: CGRect.self) {
      $0.frame(in: .named(HomePlanet.page))
    } action: {
      scene.greeting = $0
    }
  }
}

struct HomePlanet: View {
  nonisolated static let page = "home"

  let scene: HomeScene
  let eye: HomeEyeSize
  let title: CGFloat
  let insets: EdgeInsets

  var body: some View {
    GeometryReader { room in
      if let greeting = scene.greeting {
        let left = insets.leading + greeting.midX
        let top = insets.top + greeting.minY
        let words = top + eye.size - eye.lift + title

        DitherPlanet(
          scene: PlanetScene(
            size: room.size, eye: CGPoint(x: left, y: top - eye.lift + eye.size / 2),
            words: CGRect(
              x: insets.leading + greeting.minX, y: words, width: greeting.width,
              height: max(0, insets.top + greeting.maxY - words)),
            inks: DitherInks(ThemeStore.shared.theme)))
      }
    }
    .ignoresSafeArea()
  }
}
