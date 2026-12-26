#if DEBUG
  import Foundation
  import VisorKit

  enum DemoMode {
    private static let defaults = UserDefaults.standard

    static var server: Server? { defaults.string(forKey: "VisorServer").flatMap { Server.parseDemo($0) } }

    /// A header to send with each request, `-VisorHeader "Name: value"`, as the bench's gate in front
    /// of its demo on the Mac's LAN address asks.
    static var header: [String: String] {
      guard let line = defaults.string(forKey: "VisorHeader"), let colon = line.firstIndex(of: ":") else { return [:] }

      return [String(line[..<colon]): line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)]
    }

    static var link: URL? { defaults.string(forKey: "VisorOpen").flatMap(URL.init(string:)) }

    // oxlint-disable-next-line visor/comments -- a launch argument for pictures and tests
    /// `-VisorPanes "/chat/TEST-428|/terminal/home"` opens those panes at launch, in reading order.
    static var panes: [String] {
      defaults.string(forKey: "VisorPanes")?.split(separator: "|").map(String.init) ?? []
    }

    // oxlint-disable-next-line visor/comments -- a launch argument for tests
    /// `-VisorKeepPanes YES` saves the demo's panes and brings them back, which demos otherwise don't.
    static var keepsPanes: Bool { defaults.bool(forKey: "VisorKeepPanes") }

    // oxlint-disable-next-line visor/comments -- XCUITest relaunches keep app data
    /// `-VisorFresh <token>` clears the app's own defaults, once per token, so a UI test starts from settings no test
    /// before it changed and its own relaunches keep what they saved. The app group and the Keychain stay.
    static func startFresh() {
      guard let token = defaults.string(forKey: "VisorFresh"), defaults.string(forKey: "VisorFreshened") != token,
        let domain = Bundle.main.bundleIdentifier
      else { return }

      defaults.removePersistentDomain(forName: domain)
      defaults.set(token, forKey: "VisorFreshened")
    }

    // oxlint-disable-next-line visor/comments -- a launch argument the picture scripts pass
    /// `-VisorSteady YES` keeps the greeting and the message box on their first line, for pictures that must match.
    static var steady: Bool { defaults.bool(forKey: "VisorSteady") }

    static var quickAsk: Bool { defaults.bool(forKey: "VisorQuickAskDemo") }

    /// Shows stand-in runs in the Live Activity instead of the demo's: `-VisorActivityDemo working`,
    /// `chat`, `many`, `crowd` or `needs`.
    static var activity: String? { defaults.string(forKey: "VisorActivityDemo") }

    /// Shows the mascot mid-answer without a microphone, which the simulator lacks:
    /// `-VisorMascotDemo speaking`, `listening` or `thinking`.
    static var mascot: String? { defaults.string(forKey: "VisorMascotDemo") }

    static var demoVoiceLevels: [Float] {
      (0..<VoiceLevels.count).map { Float(0.22 + 0.68 * abs(sin(Double($0) * 0.85 + 0.4))) }
    }

    static var standBy: Bool { defaults.bool(forKey: "VisorStandByDemo") }

    static var panel: String? { defaults.string(forKey: "VisorShow") }

    static var offline: Bool { defaults.bool(forKey: "VisorOffline") }

    static let linkedClient: VisorClient? = defaults.string(forKey: "VisorLinkedServer")
      .flatMap { Server.parseDemo($0) }
      .map { VisorClient(server: $0, cookie: nil, configuration: configuration) }

    nonisolated static var hold: Double { UserDefaults.standard.double(forKey: "VisorHold") }

    nonisolated static var holdLaunch: Bool { UserDefaults.standard.bool(forKey: "VisorHoldLaunch") }

    // oxlint-disable-next-line visor/comments -- why UI tests skip the intro
    /// `-VisorSkipIntro YES` starts on the app itself, since the intro takes a tap meant for what it covers to skip it.
    static var skipsIntro: Bool { defaults.bool(forKey: "VisorSkipIntro") }

    static var configuration: URLSessionConfiguration {
      let configuration = URLSessionConfiguration.default

      configuration.httpAdditionalHeaders = header

      if hold > 0 { configuration.protocolClasses = [HeldLoading.self] }

      return configuration
    }
  }

  nonisolated private final class HeldLoading: URLProtocol, URLSessionDataDelegate, @unchecked Sendable {
    private var waiting: Task<Void, Never>?
    private var forwarded: URLSessionDataTask?

    override class func canInit(with request: URLRequest) -> Bool { true }

    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
      let path = request.url?.path
      let held = path != VisorClient.sessionPath || DemoMode.holdLaunch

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
