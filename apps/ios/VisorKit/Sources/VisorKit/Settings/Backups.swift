import Foundation

public struct BackupsSnapshot: Decodable, Sendable, Hashable {
  public let beforeUpdates: Bool
  public let keep: Int
  public let bootId: String
  public let restarting: Bool?
  public let error: String?
  public let available: Bool
  public let backups: [Backup]
  public let last: BackupResult?
  public let missedUpgradeBackup: BackupResult?
  public let build: String?

  public var status: BackendStatus {
    BackendStatus(bootId: bootId, available: available, restarting: restarting == true, error: error)
  }
}

public struct Backup: Decodable, Sendable, Hashable, Identifiable {
  public let name: String
  public let made: String
  public let build: String?
  public let at: String
  public let size: Int64

  public var id: String { name }
}

public struct BackupResult: Decodable, Sendable, Hashable {
  public let action: String
  public let outcome: String
  public let at: String
  public let message: String
}

extension VisorClient {
  public func backups() async throws -> BackupsSnapshot { try await get("/api/backups") }

  public func saveBackups(beforeUpdates: Bool, keep: Int) async throws -> BackupsSnapshot {
    nonisolated struct Change: Encodable {
      let beforeUpdates: Bool
      let keep: Int
    }

    return try await put("/api/backups/settings", Change(beforeUpdates: beforeUpdates, keep: keep))
  }

  public func removeBackup(_ name: String) async throws -> BackupsSnapshot {
    try await Self.decoder.decode(
      BackupsSnapshot.self, from: data(for: request(Self.backupPath(name), method: "DELETE")).0)
  }

  // oxlint-disable-next-line visor/comments -- a dropped HTTP response may still have reached the server
  /// A dropped answer may have been taken, so the caller waits for the new start rather than asking twice.
  public func restartForBackup(bootId: String, restoring name: String? = nil) async throws {
    try await send(name.map { Self.backupPath($0) + "/restore" } ?? "/api/backups", ["bootId": bootId])
  }

  public func backupsAfterRestart(before: String) async throws -> BackupsSnapshot? {
    let deadline = ContinuousClock.now + BackupsSnapshot.restartWait

    while ContinuousClock.now < deadline {
      try await Task.sleep(for: BackendRestart.readEvery)

      let read: BackupsSnapshot

      do {
        read = try await backups()
      } catch let error as VisorError where error.signedOut {
        return nil
      } catch {
        continue
      }

      switch BackendRestart.boot(read.status, before: before) {
      case .wait: continue
      case .back: return read
      case .failed(let problem): throw VisorError(status: 0, message: problem)
      }
    }

    throw VisorError(
      status: 0, message: "Visor is still starting, or didn't come back. Check backend.log in ~/.config/visor.")
  }

  private static func backupPath(_ name: String) -> String {
    "/api/backups/\(name.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(["/"])) ?? name)"
  }
}
