import Foundation
import Observation
import VisorKit

@Observable
final class GroupUpdates {
  private(set) var read: GroupUpdate?
  private(set) var unsupported = false
  private(set) var outcome: GroupUpdate.Summary?
  @ObservationIgnored private var startedHere = false
  @ObservationIgnored private var client: VisorClient?

  var running: Bool { read?.running == true }

  func follow(_ client: VisorClient) {
    if client.server != self.client?.server { forget() }

    self.client = client
  }

  func forget() {
    client = nil
    read = nil
    unsupported = false
    outcome = nil
    startedHere = false
  }

  func watch(seen: () async -> Void = {}) async {
    while !unsupported {
      await load()

      do { try await Task.sleep(for: GroupUpdate.every(running: running)) } catch { return }

      await seen()
    }
  }

  // oxlint-disable-next-line visor/comments -- the server that runs the update restarts at its end
  /// Keeps what it read last while the server is away, which is how its own update looks from here.
  private func load() async {
    guard let client else { return }

    do {
      let found = try await client.updates()

      if client.server == self.client?.server { take(found) }
    } catch let error as VisorError where error.status == 404 {
      unsupported = true
    } catch {}
  }

  func start() async throws {
    guard let client else { return }

    outcome = nil
    startedHere = true

    do { take(try await client.startUpdate()) } catch {
      startedHere = false

      throw error
    }
  }

  private func take(_ found: GroupUpdate) {
    read = found

    guard startedHere, !running else { return }

    startedHere = false
    outcome = found.summary
  }
}
