#if DEBUG
  import Foundation
  import VisorKit

  /// The launch arguments screenshot tours and UI checks start a debug build with, against the demo
  /// from `bun run dev:demo`, and the stand-ins they ask for.
  enum DemoMode {
    private static let defaults = UserDefaults.standard

    /// Signs in to the demo by itself: `-VisorServer http://127.0.0.1:3142`.
    static var server: Server? { defaults.string(forKey: "VisorServer").flatMap { Server.parse($0) } }

    /// Opens a screen at launch: `-VisorOpen visor://chat/TEST-428`.
    static var link: URL? { defaults.string(forKey: "VisorOpen").flatMap(URL.init(string:)) }

    /// Walks Ask Visor's island through a question: `-VisorQuickAskDemo YES`.
    static var quickAsk: Bool { defaults.bool(forKey: "VisorQuickAskDemo") }

    /// Says the phone is offline, which the simulator can't be: `-VisorOffline YES`.
    static var offline: Bool { defaults.bool(forKey: "VisorOffline") }

    /// Stands the demo in for its linked member, which has no server of its own: `-VisorFakeLinked YES`.
    static var fakeLinked: Bool { defaults.bool(forKey: "VisorFakeLinked") }

    /// A forecast for the weather cards without Home Assistant, from this hour on:
    /// `-VisorFakeForecast YES`.
    static var forecast: Forecast? { defaults.bool(forKey: "VisorFakeForecast") ? sampleForecast() : nil }

    private static func sampleForecast() -> Forecast? {
      let calendar = Calendar.current
      let hour = calendar.dateInterval(of: .hour, for: .now)?.start ?? .now
      let today = calendar.startOfDay(for: .now)
      let hourly = (0..<12).map { index in
        let at = ISO8601.string(hour.addingTimeInterval(Double(index) * 3600))
        let condition = index < 4 ? "partlycloudy" : "rainy"

        return
          #"{"at":"\#(at)","temperature":\#(62 - index),"condition":"\#(condition)","precipitation":\#(index * 8)}"#
      }
      let daily = ["cloudy", "sunny", "sunny", "cloudy", "sunny", "sunny", "cloudy"].enumerated().map {
        index, condition in
        let date = CalendarSources.day(calendar.date(byAdding: .day, value: index, to: today) ?? today)

        return
          #"{"date":"\#(date)","high":\#(64 + index),"low":\#(48 + index),"condition":"\#(condition)","precipitation":\#(index * 10)}"#
      }
      let now =
        #"{"temperature":62.4,"unit":"°F","condition":"partlycloudy","apparent":60,"humidity":54,"windSpeed":9,"windUnit":"mph","uv":3}"#
      let json =
        #"{"now":\#(now),"hourly":[\#(hourly.joined(separator: ","))],"daily":[\#(daily.joined(separator: ","))]}"#

      return try? JSONDecoder().decode(Forecast.self, from: Data(json.utf8))
    }
  }
#endif
