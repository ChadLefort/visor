import Foundation
import Testing

@testable import VisorKit

struct ForecastTests {
  // As the web's home fixture writes Home Assistant's forecast.
  static let sample =
    #"{"now":{"temperature":62.4,"unit":"°F","condition":"partlycloudy","apparent":60,"humidity":54,"windSpeed":9,"windUnit":"mph","uv":3},"hourly":[{"at":"2026-11-21T09:00:00.000Z","temperature":62,"condition":"partlycloudy","precipitation":0},{"at":"2026-11-21T10:00:00.000Z","temperature":61,"condition":"partlycloudy","precipitation":8},{"at":"2026-11-21T11:00:00.000Z","temperature":60,"condition":"partlycloudy","precipitation":16},{"at":"2026-11-21T12:00:00.000Z","temperature":59,"condition":"partlycloudy","precipitation":24},{"at":"2026-11-21T13:00:00.000Z","temperature":58,"condition":"rainy","precipitation":32},{"at":"2026-11-21T14:00:00.000Z","temperature":57,"condition":"rainy","precipitation":40},{"at":"2026-11-21T15:00:00.000Z","temperature":56,"condition":"rainy","precipitation":48},{"at":"2026-11-21T16:00:00.000Z","temperature":55,"condition":"rainy","precipitation":56},{"at":"2026-11-21T17:00:00.000Z","temperature":54,"condition":"rainy","precipitation":64},{"at":"2026-11-21T18:00:00.000Z","temperature":53,"condition":"rainy","precipitation":72},{"at":"2026-11-21T19:00:00.000Z","temperature":52,"condition":"rainy","precipitation":80},{"at":"2026-11-21T20:00:00.000Z","temperature":51,"condition":"rainy","precipitation":88}],"daily":[{"date":"2026-11-21","high":64,"low":48,"condition":"cloudy","precipitation":0},{"date":"2026-11-22","high":65,"low":49,"condition":"sunny","precipitation":10},{"date":"2026-11-23","high":66,"low":50,"condition":"sunny","precipitation":20},{"date":"2026-11-24","high":67,"low":51,"condition":"cloudy","precipitation":30},{"date":"2026-11-25","high":68,"low":52,"condition":"sunny","precipitation":40},{"date":"2026-11-26","high":69,"low":53,"condition":"sunny","precipitation":50},{"date":"2026-11-27","high":70,"low":54,"condition":"cloudy","precipitation":60}]}"#

  @Test func decodesTheNowHoursAndDays() throws {
    let forecast = try JSONDecoder().decode(Forecast.self, from: Data(Self.sample.utf8))

    #expect(forecast.now?.temperature == 62.4)
    #expect(forecast.hourly.count == 12)
    #expect(forecast.hourly[0].date == ISO8601.date("2026-11-21T09:00:00Z"))
    #expect(forecast.daily.count == 7)
    #expect(
      forecast.daily[0].day.map { Calendar.current.dateComponents([.year, .month, .day], from: $0) }
        == DateComponents(year: 2026, month: 11, day: 21))
    #expect(forecast.daily[0].low == 48)
  }
}
