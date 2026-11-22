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

    /// Shows stand-in runs in the Live Activity instead of the demo's: `-VisorActivityDemo working`,
    /// `chat`, `many`, `crowd` or `needs`.
    static var activity: String? { defaults.string(forKey: "VisorActivityDemo") }

    /// Draws the runs' StandBy layout full screen, which the simulator can't show itself:
    /// `-VisorStandByDemo YES`.
    static var standBy: Bool { defaults.bool(forKey: "VisorStandByDemo") }

    /// Types into a conversation's composer, from the environment since arguments would mangle its
    /// newlines: `VisorDraft`.
    static var draft: String? { ProcessInfo.processInfo.environment["VisorDraft"] }

    /// Opens a conversation's panel: `-VisorShow progress` or `details`.
    static var panel: String? { defaults.string(forKey: "VisorShow") }

    /// Says the phone is offline, which the simulator can't be: `-VisorOffline YES`.
    static var offline: Bool { defaults.bool(forKey: "VisorOffline") }

    /// Stands the demo in for its linked member, which has no server of its own: `-VisorFakeLinked YES`.
    static var fakeLinked: Bool { defaults.bool(forKey: "VisorFakeLinked") }

    /// Holds every request but the session back this many seconds, so each screen shows its loading
    /// ghosts: `-VisorHold 600`. With `-VisorHoldLaunch YES` the session waits too, for the launch loader.
    nonisolated static var hold: Double { UserDefaults.standard.double(forKey: "VisorHold") }

    nonisolated static var holdLaunch: Bool { UserDefaults.standard.bool(forKey: "VisorHoldLaunch") }

    /// The demo client's connection: held back by `hold` when it's set.
    static var configuration: URLSessionConfiguration {
      let configuration = URLSessionConfiguration.default

      if hold > 0 { configuration.protocolClasses = [HeldLoading.self] }

      return configuration
    }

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

  /// Sends a request on after `DemoMode.hold` seconds and passes its answer back as it streams in.
  nonisolated private final class HeldLoading: URLProtocol, URLSessionDataDelegate, @unchecked Sendable {
    private var waiting: Task<Void, Never>?
    private var forwarded: URLSessionDataTask?

    override class func canInit(with request: URLRequest) -> Bool { true }

    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
      let held = request.url?.path != "/api/session" || DemoMode.holdLaunch

      waiting = Task { @Sendable [weak self] in
        if held { try? await Task.sleep(for: .seconds(DemoMode.hold)) }

        guard let self, !Task.isCancelled else { return }

        let session = URLSession(configuration: .ephemeral, delegate: self, delegateQueue: nil)

        forwarded = session.dataTask(with: request)
        forwarded?.resume()
        session.finishTasksAndInvalidate()
      }
    }

    override func stopLoading() {
      waiting?.cancel()
      forwarded?.cancel()
    }

    func urlSession(
      _ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse
    ) async -> URLSession.ResponseDisposition {
      client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)

      return .allow
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
      client?.urlProtocol(self, didLoad: data)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: (any Error)?) {
      if let error {
        client?.urlProtocol(self, didFailWithError: error)
      } else {
        client?.urlProtocolDidFinishLoading(self)
      }
    }
  }
#endif
