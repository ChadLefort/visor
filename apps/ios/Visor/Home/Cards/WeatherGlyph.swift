import SwiftUI
import VisorKit

struct WeatherGlyph: View {
  let condition: String

  var body: some View {
    let symbol = HomeWeather.symbol(condition)
    let accent = Self.accent(condition)

    Image(systemName: symbol)
      .symbolRenderingMode(.palette)
      .foregroundStyle(symbol.hasPrefix("cloud") || symbol == "wind" ? Palette.text : accent, accent)
  }

  private static func accent(_ condition: String) -> Color {
    switch condition {
    case "sunny", "partlycloudy", "lightning", "lightning-rainy", "exceptional": Palette.yellow
    case "rainy", "pouring": Palette.blue
    case "snowy", "snowy-rainy", "hail": Palette.cyan
    case "clear-night": Palette.purple
    default: Palette.muted
    }
  }
}

struct TemperatureBar: View {
  let low: Double
  let high: Double
  let range: ClosedRange<Double>

  var body: some View {
    GeometryReader { geometry in
      let width = geometry.size.width
      let span = range.upperBound - range.lowerBound
      let start = (low - range.lowerBound) / span * width
      let end = (high - range.lowerBound) / span * width

      Capsule().fill(Palette.panelDark)
        .overlay(alignment: .leading) {
          Capsule()
            .fill(
              LinearGradient(
                colors: [Palette.cyan, Palette.yellow, Palette.orange], startPoint: .leading, endPoint: .trailing)
            )
            .frame(width: max(6, end - start))
            .offset(x: start)
        }
    }
    .frame(height: 5)
  }
}
