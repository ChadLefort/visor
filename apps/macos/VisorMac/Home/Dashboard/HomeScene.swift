import SwiftUI
import VisorKit

struct HomeSizes {
  static let top = Space.xs
  static let foot = Space.md
  static let bottom = Space.xl
  static let gap: CGFloat = 28
  static let restingComposer: CGFloat = 161

  private static let words: CGFloat = 83
  private static let weather: CGFloat = 33
  private static let rows: ClosedRange<CGFloat> = 27...HomeGridLayout.row
  private static let lowRow: CGFloat = 38
  private static let eyes: ClosedRange<CGFloat> = 96...228
  private static let usualEye: CGFloat = 200
  private static let titles: ClosedRange<CGFloat> = 14...50
  private static let raised: CGFloat = 56 / 228

  let eye: CGFloat
  let lift: CGFloat
  let title: CGFloat
  let row: CGFloat

  init(_ boxes: [HomeBox], in pane: CGSize, width: CGFloat, composer: CGFloat, weather: Bool) {
    let wide = width >= HomeGridLayout.wide
    let growth = (Self.titles.upperBound - Self.titles.lowerBound) / (Self.eyes.upperBound - Self.eyes.lowerBound)
    let grid = { HomeGridLayout(boxes: boxes, row: $0).height(width) }
    let page =
      pane.height - Self.foot - Self.top - Self.bottom - Self.words - (weather ? Self.weather : 0) - Self.gap
    let resting = page - Self.restingComposer
    let usual = Self.usualEye + Self.titles.lowerBound + (Self.usualEye - Self.eyes.lowerBound) * growth
    let tall = grid(Self.rows.upperBound)
    let lowest = boxes.contains { $0.h == 1 } ? Self.lowRow : Self.rows.lowerBound
    let low = grid(lowest)
    let squeeze = wide && tall > low ? min(1, max(0, (tall - resting + usual) / (tall - low))) : 0

    row = (Self.rows.upperBound - squeeze * (Self.rows.upperBound - lowest)).rounded(.down)

    let used = grid(row)
    let left = (resting - used - Self.titles.lowerBound + Self.eyes.lowerBound * growth) / (1 + growth)
    let least = min(150, pane.width * 0.4, pane.height * 0.25)
    let fit = min(Self.eyes.upperBound, pane.width * 0.4, max(Self.eyes.lowerBound, least, left))

    eye = (fit / 4).rounded(.down) * 4
    title = (Self.titles.lowerBound + max(0, eye - Self.eyes.lowerBound) * growth).rounded()
    lift = max(0, min(eye * Self.raised, (page - composer - used - eye - title) / 2)).rounded()
  }
}

@Observable
final class HomeScene {
  fileprivate(set) var greeting: CGRect?
}

extension View {
  func homeGreeting(in scene: HomeScene) -> some View {
    onGeometryChange(for: CGRect.self) {
      $0.frame(in: .named(HomeGlow.page))
    } action: {
      scene.greeting = $0
    }
  }
}

struct HomeGlow: View {
  nonisolated static let page = "home"

  let scene: HomeScene
  let sizes: HomeSizes
  let insets: EdgeInsets

  var body: some View {
    let inks = DitherInks(ThemeStore.shared.theme)

    GeometryReader { room in
      if let greeting = scene.greeting {
        let top = insets.top + greeting.minY
        let words = top + sizes.eye - sizes.lift + sizes.title

        DitherGlow(
          scene: GlowScene(
            size: room.size,
            eye: CGPoint(x: insets.leading + greeting.midX, y: top - sizes.lift + sizes.eye / 2),
            radius: sizes.eye / 2, words: words...max(words, insets.top + greeting.maxY), header: insets.top, inks: inks
          )
        )
        .mounted(at: .cards)
      }
    }
    .ignoresSafeArea()
  }
}
