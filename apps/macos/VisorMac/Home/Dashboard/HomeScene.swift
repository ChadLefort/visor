import SwiftUI
import VisorKit

struct HomeSizes {
  static let top = Space.xs
  static let foot = Space.md
  static let gap: CGFloat = 28
  static let restingComposer: CGFloat = 161

  private static let words: CGFloat = 83
  private static let weather: CGFloat = 33
  private static let shore: CGFloat = 64
  private static let rows: ClosedRange<CGFloat> = 27...HomeGridLayout.row
  private static let lowRow: CGFloat = 38
  private static let eyes: ClosedRange<CGFloat> = 96...228
  private static let titles: ClosedRange<CGFloat> = 14...50
  private static let raised: CGFloat = 56 / 228

  let eye: CGFloat
  let lift: CGFloat
  let title: CGFloat
  let row: CGFloat
  let bottom: CGFloat

  init(_ boxes: [HomeBox], in pane: CGSize, width: CGFloat, composer: CGFloat, weather: Bool) {
    let wide = width >= HomeGridLayout.wide
    let growth = (Self.titles.upperBound - Self.titles.lowerBound) / (Self.eyes.upperBound - Self.eyes.lowerBound)
    let grid = { HomeGridLayout(boxes: boxes, row: $0).height(width) }
    let bottom = wide ? Self.shore : Space.xxxl
    let page =
      pane.height - Self.foot - Self.top - bottom - Self.words - (weather ? Self.weather : 0) - Self.gap
    let resting = page - Self.restingComposer
    let full = Self.eyes.upperBound + Self.titles.upperBound
    let tall = grid(Self.rows.upperBound)
    let lowest = boxes.contains { $0.h == 1 } ? Self.lowRow : Self.rows.lowerBound
    let low = grid(lowest)
    let squeeze = wide && tall > low ? min(1, max(0, (tall - resting + full) / (tall - low))) : 0

    row = (Self.rows.upperBound - squeeze * (Self.rows.upperBound - lowest)).rounded(.down)

    let used = grid(row)
    let left = (resting - used - Self.titles.lowerBound + Self.eyes.lowerBound * growth) / (1 + growth)
    let least = min(150, pane.width * 0.4, pane.height * 0.25)
    let fit = min(Self.eyes.upperBound, pane.width * 0.4, max(Self.eyes.lowerBound, least, left))

    self.bottom = bottom
    eye = (fit / 4).rounded(.down) * 4
    title = (Self.titles.lowerBound + max(0, eye - Self.eyes.lowerBound) * growth).rounded()
    lift = max(0, min(eye * Self.raised, (page - composer - used - eye - title) / 2)).rounded()
  }
}

@Observable
final class HomeScene {
  fileprivate(set) var greeting: CGRect?
  fileprivate(set) var cards: CGFloat = 0
}

extension View {
  func homeGreeting(in scene: HomeScene) -> some View {
    onGeometryChange(for: CGRect.self) {
      $0.frame(in: .named(HomePlanet.page))
    } action: {
      scene.greeting = $0
    }
  }

  func homeCards(in scene: HomeScene) -> some View {
    onGeometryChange(for: CGFloat.self) {
      $0.frame(in: .named(HomePlanet.page)).maxY
    } action: {
      scene.cards = $0
    }
  }
}

struct HomePlanet: View {
  nonisolated static let page = "home"

  private static let shoreline: CGFloat = 6
  private static let share: CGFloat = 0.735

  let scene: HomeScene
  let sizes: HomeSizes
  let insets: EdgeInsets
  let composer: CGFloat

  var body: some View {
    let theme = ThemeStore.shared.theme

    GeometryReader { room in
      ZStack {
        theme.light ? Palette.bg : Palette.bg.mix(with: .black, by: 0.255, in: .device)

        if let greeting = scene.greeting {
          let left = insets.leading + greeting.midX
          let top = insets.top + greeting.minY
          let words = top + sizes.eye - sizes.lift + sizes.title
          let cards = insets.top + scene.cards + Self.shoreline
          let composerTop = room.size.height - HomeSizes.foot - composer

          DitherPlanet(
            scene: PlanetScene(
              size: room.size, top: cards < composerTop ? cards : room.size.height * Self.share,
              eye: CGPoint(x: left, y: top - sizes.lift + sizes.eye / 2),
              words: CGRect(
                x: insets.leading + greeting.minX, y: words, width: greeting.width,
                height: max(0, insets.top + greeting.maxY - words)),
              inks: DitherInks(theme))
          )
          .mounted(at: .cards)
        }
      }
    }
    .ignoresSafeArea()
  }
}
