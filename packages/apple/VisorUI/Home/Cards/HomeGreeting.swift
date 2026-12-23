import SwiftUI
import VisorKit

extension EnvironmentValues {
  // oxlint-disable-next-line visor/comments -- snapshot tests set this
  /// Fixed by screens that must hold still, like snapshot tests.
  #if DEBUG
    @Entry var greetingDate: Date? = DemoMode.steady ? .now : nil
  #else
    @Entry var greetingDate: Date? = nil
  #endif
}

struct HomeGreeting<Mark: View, Summary: View>: View {
  @Environment(AppModel.self) private var app
  @Environment(\.greetingDate) private var greetingDate
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var roll = Double.random(in: 0..<1)
  var gaps = HomeGreetingGaps.phone
  @ViewBuilder let mark: Mark
  @ViewBuilder let summary: Summary

  var body: some View {
    VStack(spacing: gaps.lines) {
      Button {
        app.openMascot()
      } label: {
        mark
      }
      .buttonStyle(.plain)
      .hint("Talk to Visor")
      .padding(.bottom, gaps.title - gaps.lines)

      TypedText(text: salutation, size: gaps.size, tracking: gaps.tracking, weight: gaps.weight)
        .task(id: salutation) {
          if !TypedText.typedOnce && !reduceMotion { await app.homeEye.readAlong(salutation.count) }
        }

      if let weather = app.homeSources.weather {
        Label(weather.line, systemImage: weather.symbol)
          .font(gaps.font)
          .foregroundStyle(Palette.muted)
      }

      summary
    }
  }

  private var salutation: String {
    let date = greetingDate ?? .now
    let calendar = Calendar.current
    let hour = calendar.component(.hour, from: date)
    let weekday = calendar.component(.weekday, from: date) - 1

    return Greeting.line(hour: hour, weekday: weekday, name: app.owner?.firstName, roll: greetingDate == nil ? roll : 0)
  }
}

struct HomeGreetingGaps {
  static let phone = HomeGreetingGaps(title: 14, lines: 14, font: .subheadline)

  let title: CGFloat
  let lines: CGFloat
  let font: Font
  var size: CGFloat = 32
  var tracking: CGFloat = 0.04
  var weight = Font.Weight.semibold
}

extension Greeting {
  static func needs(_ count: Int) -> String { needing(count) + "." }
  static func needing(_ count: Int) -> String { count == 1 ? "1 thing needs you" : "\(count) things need you" }
}

struct TintedIconLabel: LabelStyle {
  let tint: Color

  func makeBody(configuration: Configuration) -> some View {
    HStack(spacing: 6) {
      configuration.icon.foregroundStyle(tint)
      configuration.title
    }
  }
}
