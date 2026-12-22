import Foundation

// oxlint-disable-next-line visor/comments -- the DevTools protocol reaches every extension in the same browser
/// What a server may ask of one page in the app's own browser. A DevTools session can reach an extension by attaching
/// to it, by opening its pages, or by running code in the world its content script lives in, so each is refused here.
public struct BrowserRelayLock {
  public enum Refusal: LocalizedError, Equatable {
    case method, address, page, session, world, attachment

    public var errorDescription: String? {
      switch self {
      case .method: "Visor doesn't allow this browser command."
      case .address: "Visor only opens web pages and files here."
      case .page: "This page belongs to the browser or an extension."
      case .session: "This frame isn't part of the page."
      case .world: "This script world isn't yours."
      case .attachment: "Visor doesn't allow attaching this way."
      }
    }
  }

  public enum Passage: Equatable, Sendable {
    case forward
    case withhold
    case detach(String)
  }

  private struct Attached: Decodable {
    struct Target: Decodable {
      let type: String
      let url: String
    }

    let sessionId: String
    let targetInfo: Target
  }

  private struct Detached: Decodable { let sessionId: String }

  private struct World: Decodable { let executionContextId: Int }

  private struct Place {
    var origin: String?
    var worlds: Set<Int> = []
  }

  private let methods = Set(BrowserRelayRules.shared.pageMethods)
  private let events = Set(BrowserRelayRules.shared.pageEvents)
  private var attaches = false
  private var frames: Set<String> = []
  private var places: [String?: Place] = [:]

  public init() {}

  public static func allows(page address: String) -> Bool {
    if address.isEmpty { return true }

    guard let scheme = URL(string: address)?.scheme?.lowercased() else { return false }

    if scheme == "blob" { return allows(page: String(address.dropFirst("blob:".count))) }

    return ["http", "https", "file", "about", "data", "chrome-error"].contains(scheme)
  }

  public mutating func check(
    _ method: String, _ params: [String: JSONValue], frame: String?, at address: String
  ) throws(Refusal) {
    guard methods.contains(method) else { throw .method }

    if let frame, !frames.contains(frame) { throw .session }

    if method == "Page.navigate" {
      guard Self.opens(params["url"]?.string ?? "") else { throw .address }

      return
    }

    guard Self.allows(page: address) else { throw .page }

    arrive(at: address, frame)

    guard owns(params, in: frame) else { throw .world }

    if method == "Target.setAutoAttach" {
      guard params["flatten"]?.bool == true, params["waitForDebuggerOnStart"]?.bool == false, params["filter"] == nil
      else { throw .attachment }

      attaches = true
    }
  }

  public mutating func answered(_ method: String, frame: String?, with result: Data) {
    guard method == "Page.createIsolatedWorld", let world = try? JSONDecoder().decode(World.self, from: result) else {
      return
    }

    places[frame, default: Place()].worlds.insert(world.executionContextId)
  }

  public mutating func passes(_ event: String, _ params: Data) -> Passage {
    if event == "Target.detachedFromTarget", let gone = try? JSONDecoder().decode(Detached.self, from: params) {
      places[gone.sessionId] = nil
      frames.remove(gone.sessionId)
    }

    guard events.contains(event) else { return .withhold }

    guard event == "Target.attachedToTarget" else { return .forward }

    guard attaches, let attached = try? JSONDecoder().decode(Attached.self, from: params) else { return .withhold }

    guard attached.targetInfo.type == "iframe", Self.allows(page: attached.targetInfo.url) else {
      return .detach(attached.sessionId)
    }

    frames.insert(attached.sessionId)

    return .forward
  }

  private static func opens(_ address: String) -> Bool {
    guard let url = URL(string: address), let scheme = url.scheme?.lowercased() else { return false }

    return ["http", "https", "file"].contains(scheme) || address == "about:blank"
  }

  // oxlint-disable-next-line visor/comments -- Chromium numbers worlds per process, and another site gets another process
  /// A new site's process counts its worlds from the start again, so an old number could be an extension's there.
  private mutating func arrive(at address: String, _ frame: String?) {
    let url = URL(string: address)
    let origin = "\(url?.scheme ?? "")://\(url?.host() ?? ""):\(url?.port ?? 0)"

    if places[frame]?.origin != origin { places[frame] = Place(origin: origin) }
  }

  private func owns(_ params: [String: JSONValue], in frame: String?) -> Bool {
    if params["uniqueContextId"] != nil { return false }

    return ["contextId", "executionContextId"].allSatisfy { key in
      guard let value = params[key] else { return true }

      return value.number.flatMap(Int.init(exactly:)).map { places[frame]?.worlds.contains($0) == true } ?? false
    }
  }
}
