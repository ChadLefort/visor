import Foundation

struct LocalBackendRules: Decodable, Sendable {
  let bun: String
  let cli: String
  let checkoutCli: String
  let resources: String
  let profile: String
  let logFile: String
  let errorCodes: [String]
  let port: Int
}

public enum LocalBackendErrorCode: String, Codable, Sendable, Hashable, CaseIterable {
  case newerBackend = "newer-backend"
  case refused
  case startFailed = "start-failed"
  case noClaim = "no-claim"
}

public struct LocalBackendClaim: Sendable, Equatable, CustomStringConvertible, CustomDebugStringConvertible {
  public let server: Server
  public let claim: String
  public let expiresAt: Double

  public init(server: Server, claim: String, expiresAt: Double) {
    self.server = server
    self.claim = claim
    self.expiresAt = expiresAt
  }

  public var description: String {
    "LocalBackendClaim(origin: \(server.origin.absoluteString), claim: <redacted>)"
  }

  public var debugDescription: String { description }
}

public struct LocalBackendFailure: LocalizedError, Sendable, Equatable {
  public let code: LocalBackendErrorCode
  public let detail: String
  public let logPath: String

  public init(code: LocalBackendErrorCode, detail: String, logPath: String) {
    self.code = code
    self.detail = detail
    self.logPath = logPath
  }

  public var title: String {
    switch code {
    case .newerBackend: "A newer Visor is already running"
    case .refused: "Visor couldn't open this profile"
    case .startFailed: "Visor's backend couldn't start"
    case .noClaim: "Automatic sign-in is off"
    }
  }

  public var message: String {
    if !detail.isEmpty { return detail }

    return switch code {
    case .newerBackend:
      "A newer version of Visor already runs for this profile. Update this app; the newer Visor keeps running."
    case .refused:
      "Visor refused to start for this profile. Check the backend log for details."
    case .startFailed:
      "The local Visor backend could not start. Check the backend log and try again."
    case .noClaim:
      "Visor is running, but signs this app in only with your owner password."
    }
  }

  public var errorDescription: String? { message }
}

#if os(macOS)
  public struct LocalBackendBundle: Sendable, Equatable {
    public let bun: URL
    public let cli: URL
    public let resources: URL?

    public init(bun: URL, cli: URL, resources: URL?) {
      self.bun = bun
      self.cli = cli
      self.resources = resources
    }

    public static func locate(
      in bundleURL: URL,
      isExecutable: (URL) -> Bool = { FileManager.default.isExecutableFile(atPath: $0.path) },
      exists: (URL) -> Bool = { FileManager.default.fileExists(atPath: $0.path) }
    ) -> LocalBackendBundle? {
      let rules = Contract.shared.localBackend
      let bun = bundleURL.appending(path: rules.bun, directoryHint: .notDirectory)
      let cli = bundleURL.appending(path: rules.cli, directoryHint: .notDirectory)
      let resources = bundleURL.appending(path: rules.resources, directoryHint: .isDirectory)

      guard isExecutable(bun), exists(cli) else { return nil }

      return LocalBackendBundle(bun: bun, cli: cli, resources: resources)
    }

    public static func checkout(
      above source: URL,
      bun: URL,
      isExecutable: (URL) -> Bool = { FileManager.default.isExecutableFile(atPath: $0.path) },
      exists: (URL) -> Bool = { FileManager.default.fileExists(atPath: $0.path) }
    ) -> LocalBackendBundle? {
      guard isExecutable(bun) else { return nil }

      var folder = source.deletingLastPathComponent()

      while folder.pathComponents.count > 1 {
        let cli = folder.appending(path: Contract.shared.localBackend.checkoutCli, directoryHint: .notDirectory)

        if exists(cli) { return LocalBackendBundle(bun: bun, cli: cli, resources: nil) }

        folder = folder.deletingLastPathComponent()
      }

      return nil
    }

    public var workingDirectory: URL { resources ?? cli.deletingLastPathComponent() }

    public static var usualServer: Server? { Server.parse("http://127.0.0.1:\(Contract.shared.localBackend.port)") }

    public static func defaultProfile(home: URL = FileManager.default.homeDirectoryForCurrentUser) -> URL {
      home.appending(path: Contract.shared.localBackend.profile, directoryHint: .isDirectory)
    }

    public static func logPath(for profile: URL) -> String {
      profile.appending(path: Contract.shared.localBackend.logFile, directoryHint: .notDirectory).path
    }

    public static func displayPath(
      _ path: String, home: URL = FileManager.default.homeDirectoryForCurrentUser
    ) -> String {
      let prefix = home.path.hasSuffix("/") ? String(home.path.dropLast()) : home.path

      guard !prefix.isEmpty, path.hasPrefix("\(prefix)/") else { return path }

      return "~" + path.dropFirst(prefix.count)
    }

    public enum Command: String, Sendable, Equatable {
      case launch
      case stop
    }

    public func arguments(command: Command = .launch, profile: URL?) -> [String] {
      var args = ["--no-env-file", cli.path, command.rawValue]

      if let resources { args += ["--resources", resources.path] }

      if let profile { args += ["--root", profile.path] }

      return args
    }
  }
#endif

public enum LocalBackendPhase: Sendable, Equatable {
  case idle
  case starting
  case restarting
  case stopping
  case stopped
}

public struct LocalBackendLifecycle: Sendable, Equatable {
  public enum StopDecision: Sendable, Equatable {
    case stopNow
    case confirm(runningCount: Int)
  }

  public var phase: LocalBackendPhase = .idle
  public var failure: LocalBackendFailure?
  public var confirmingStop = false

  public init(phase: LocalBackendPhase = .idle, failure: LocalBackendFailure? = nil, confirmingStop: Bool = false) {
    self.phase = phase
    self.failure = failure
    self.confirmingStop = confirmingStop
  }

  public var isStarting: Bool { phase == .starting }
  public var isRestarting: Bool { phase == .restarting }
  public var isStopping: Bool { phase == .stopping }
  public var isStopped: Bool { phase == .stopped }
  public var isBusy: Bool { phase == .starting || phase == .restarting || phase == .stopping }

  public var statusLabel: String? {
    switch phase {
    case .idle: nil
    case .starting: "Starting…"
    case .restarting: "Restarting…"
    case .stopping: "Stopping…"
    case .stopped: "Stopped"
    }
  }

  public mutating func beginStart() {
    phase = .starting
    failure = nil
    confirmingStop = false
  }

  public mutating func beginRestart() {
    phase = .restarting
    failure = nil
    confirmingStop = false
  }

  public mutating func beginStop() {
    phase = .stopping
    failure = nil
    confirmingStop = false
  }

  public mutating func markRunning() {
    phase = .idle
    failure = nil
    confirmingStop = false
  }

  public mutating func markStopped() {
    phase = .stopped
    failure = nil
    confirmingStop = false
  }

  public mutating func fail(_ problem: LocalBackendFailure) {
    phase = .idle
    failure = problem
    confirmingStop = false
  }

  public mutating func reset() {
    phase = .idle
    failure = nil
    confirmingStop = false
  }

  public static func controlsAvailable(
    canLaunch: Bool,
    signedOut: Bool,
    viewingRemote: Bool,
    server: Server?,
    phase: LocalBackendPhase,
    hasFailure: Bool
  ) -> Bool {
    guard canLaunch, !signedOut, !viewingRemote else { return false }

    return server?.isLoopback == true || phase != .idle || hasFailure
  }

  public static func stopDecision(runningCount: Int) -> StopDecision {
    runningCount > 0 ? .confirm(runningCount: runningCount) : .stopNow
  }

  public static func stopConfirmationTitle(runningCount: Int) -> String {
    runningCount == 1
      ? "Stop Visor while 1 chat is running?"
      : "Stop Visor while \(runningCount) chats are running?"
  }

  public static var stopConfirmationMessage: String {
    "Running chats will be interrupted until you start the backend again."
  }
}

public enum LaunchDestination: Sendable, Equatable {
  case localBackend
  case remote(Server)
  case signIn

  public static func resolve(
    saved: Server?, hasBundledPayload: Bool, requirePayload: Bool
  ) -> LaunchDestination {
    if let saved {
      if saved.isLoopback { return hasBundledPayload || requirePayload ? .localBackend : .remote(saved) }

      return .remote(saved)
    }

    return hasBundledPayload || requirePayload ? .localBackend : .signIn
  }
}

public enum LocalBackendOutput {
  private struct SuccessPayload: Decodable {
    let origin: String
    let claim: String
    let expiresAt: Double
  }

  private struct ErrorPayload: Decodable {
    struct Body: Decodable {
      let code: String
      let message: String
    }

    let error: Body
  }

  public static func parse(
    stdout: Data, stderr: Data, exitCode: Int32, logPath: String
  ) -> Result<LocalBackendClaim, LocalBackendFailure> {
    let decoder = JSONDecoder()

    for line in lines(from: stdout).reversed() {
      let bytes = Data(line.utf8)

      if let failed = try? decoder.decode(ErrorPayload.self, from: bytes) {
        let code = LocalBackendErrorCode(rawValue: failed.error.code) ?? .startFailed

        return .failure(
          LocalBackendFailure(
            code: code,
            detail: failed.error.message.trimmingCharacters(in: .whitespacesAndNewlines),
            logPath: logPath))
      }

      if exitCode == 0, let ok = try? decoder.decode(SuccessPayload.self, from: bytes) {
        return validated(ok, logPath: logPath)
      }
    }

    let detail = sanitized(lines(from: stderr).last)

    return .failure(LocalBackendFailure(code: .startFailed, detail: detail, logPath: logPath))
  }

  public static func parseStop(
    stdout: Data, stderr: Data, exitCode: Int32, logPath: String
  ) -> Result<Void, LocalBackendFailure> {
    if exitCode == 0 { return .success(()) }

    let detail = sanitized(lines(from: stderr).last ?? lines(from: stdout).last)

    return .failure(
      LocalBackendFailure(
        code: .startFailed,
        detail: detail.isEmpty ? "Visor's local backend could not stop. Check the backend log and try again." : detail,
        logPath: logPath))
  }

  private static func validated(
    _ payload: SuccessPayload, logPath: String
  ) -> Result<LocalBackendClaim, LocalBackendFailure> {
    guard
      let url = URL(string: payload.origin),
      let components = URLComponents(url: url, resolvingAgainstBaseURL: false),
      components.path.isEmpty,
      components.query == nil,
      components.fragment == nil,
      components.user == nil,
      components.password == nil,
      !payload.claim.isEmpty
    else {
      return .failure(
        LocalBackendFailure(
          code: .startFailed, detail: "Visor's local backend returned an invalid launch response.", logPath: logPath))
    }

    let server = Server(origin: url)

    guard server.isLoopback else {
      return .failure(
        LocalBackendFailure(
          code: .startFailed, detail: "Visor's local backend returned a non-local address.", logPath: logPath))
    }

    return .success(LocalBackendClaim(server: server, claim: payload.claim, expiresAt: payload.expiresAt))
  }

  private static func lines(from data: Data) -> [String] {
    String(decoding: data, as: UTF8.self)
      .split(whereSeparator: \.isNewline)
      .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
      .filter { !$0.isEmpty }
  }

  private static func sanitized(_ line: String?) -> String {
    guard let line else { return "" }

    let clean = String(line.unicodeScalars.filter { !CharacterSet.controlCharacters.contains($0) })
      .trimmingCharacters(in: .whitespacesAndNewlines)

    return clean.count > 300 ? String(clean.prefix(300)) : clean
  }
}

extension VisorClient {
  public func redeemLocalLaunch(claim: String) async throws -> SessionCookie {
    struct ClaimBody: Encodable {
      let claim: String
    }

    let body = try Self.encoder.encode(ClaimBody(claim: claim))
    let (_, response) = try await data(
      for: request(Contract.shared.authEndpoints.localLaunch, method: "POST", body: body))

    return try sessionCookie(response)
  }
}
