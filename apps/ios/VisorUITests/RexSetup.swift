import XCTest

// oxlint-disable-next-line visor/comments
/// Sets up the Rex demo's sessions through Visor's API, as the app asks it to, so each Rex test starts
/// from what it needs whatever the tests before it left.
enum RexSetup {
  struct Window: Decodable {
    struct Pane: Decodable { let id: String }

    let id: String
    let label: String
    let panes: [Pane]
  }

  struct Session: Decodable {
    let id: String
    let label: String
    let windows: [Window]
  }

  struct Pane: Decodable {
    let session: String
    let block: String

    var link: String { "visor://rex/\(session)/\(block)" }
  }

  private struct Listing: Decodable { let sessions: [Session] }

  private struct Acted: Decodable { let focus: Pane? }

  static func sessions() async throws -> [Session] {
    let listing: Listing = try await DemoAPI.get("/api/rex/sessions", on: Demo.rexServer)

    return listing.sessions
  }

  static func closeAll() async throws {
    for session in try await sessions() { try await act(session.id, ["action": "close-session"]) }
  }

  @discardableResult
  static func start(_ label: String) async throws -> Pane {
    let started: Acted = try await DemoAPI.post("/api/rex/sessions", [String: String](), on: Demo.rexServer)
    let pane = try XCTUnwrap(started.focus, "Rex started no session")

    try await act(pane.session, ["action": "rename-session", "label": label])

    return pane
  }

  static func split() async throws -> Pane {
    let pane = try await start("panes")

    try await act(pane.session, ["action": "split-right", "block": pane.block])

    return pane
  }

  static func alphaAndBeta() async throws {
    try await closeAll()

    let one = try await start("alpha")
    let tab = try await act(one.session, ["action": "new-tab", "block": one.block])
    let two = try XCTUnwrap(tab, "No new tab")

    try await act(one.session, ["action": "split-right", "block": two.block])

    let alpha = try await sessions().first { $0.id == one.session }
    let windows = try XCTUnwrap(alpha).windows

    for window in windows {
      let label = window.panes.contains { $0.id == one.block } ? "one" : "two"

      try await act(one.session, ["action": "rename-window", "window": window.id, "label": label])
    }

    try await start("beta")
  }

  @discardableResult
  static func act(_ session: String, _ action: [String: String]) async throws -> Pane? {
    let acted: Acted = try await DemoAPI.post("/api/rex/sessions/\(session)/actions", action, on: Demo.rexServer)

    return acted.focus
  }
}
