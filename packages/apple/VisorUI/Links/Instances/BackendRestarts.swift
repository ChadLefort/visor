import Foundation
import Observation
import VisorKit

@Observable
final class BackendRestarts {
  private(set) var read = Resource<[LinkedBackend]>()
  private(set) var progress: [String: String] = [:]
  private(set) var pending = false
  private(set) var unsupported = false
  @ObservationIgnored private var client: VisorClient?
  @ObservationIgnored private var run: Task<Void, Never>?

  private var words: BackendRestart.Words { BackendRestart.words }

  func follow(_ client: VisorClient) {
    if client.server != self.client?.server {
      read = Resource()
      unsupported = false
    }

    self.client = client
  }

  func forget() {
    run?.cancel()
    client = nil
    read = Resource()
    progress = [:]
    pending = false
    unsupported = false
  }

  func watch(seen: () async -> Void = {}) async {
    while !unsupported {
      await load()

      do { try await Task.sleep(for: BackendRestart.statusEvery) } catch { return }

      await seen()
    }
  }

  func load() async {
    await read.load(client) { client in
      do {
        return try await client.linkedBackends()
      } catch let error as VisorError where error.status == 404 {
        unsupported = true

        return []
      }
    }
  }

  func backend(_ url: String) -> BackendStatus? { read.value?.first { $0.url == url }?.backend }

  func notes(for members: [LinkMember], updates: GroupUpdate? = nil) -> [String: String]? {
    guard !unsupported else { return nil }

    let state: BackendRestart.Read = read.problem != nil ? .failed : read.value != nil ? .read : .loading

    return Dictionary(
      members.map {
        (
          $0.url,
          BackendRestart.note(
            progress: progress[$0.url], pending: pending, read: state, backend: backend($0.url),
            update: updates?.note(for: $0.url))
        )
      },
      uniquingKeysWith: { first, _ in first })
  }

  func restartable(_ members: [LinkMember]) -> Set<String> {
    Set(members.map(\.url).filter { BackendRestart.canRestart(backend($0)) })
  }

  var anyAvailable: Bool { read.value?.contains { $0.backend?.available == true } ?? false }

  // oxlint-disable-next-line visor/comments -- why it isn't tied to the view
  /// Runs on past Settings closing, so a group restart isn't left halfway.
  func restart(_ urls: [String], last selfURL: String?) {
    guard let client, !pending else { return }

    pending = true
    run = Task {
      for url in BackendRestart.order(urls, last: selfURL) where !Task.isCancelled {
        await restartOne(url, on: client)
      }

      pending = false
      await load()
    }
  }

  private func restartOne(_ url: String, on client: VisorClient) async {
    progress[url] = words.checking

    let before = try? await client.linkedBackends(only: url).first { $0.url == url }?.backend

    if let skip = BackendRestart.skip(before) {
      progress[url] = skip

      return
    }

    guard let before else { return }

    progress[url] = words.restarting

    do {
      try await send(url, bootId: before.bootId, on: client)
      progress[url] = words.reconnecting
      try await waitForNewBoot(url, before: before.bootId, on: client)
      progress[url] = words.connected
    } catch is CancellationError {
      return
    } catch {
      progress[url] = words.failedPrefix + error.localizedDescription
    }
  }

  private func send(_ url: String, bootId: String, on client: VisorClient) async throws {
    do {
      _ = try await client.restartBackend(url: url, bootId: bootId)
    } catch let error as VisorError where error.status != 0 {
      throw error
    } catch {
      // oxlint-disable-next-line visor/comments -- the restart may have been accepted
      // An answer that never arrived may still have started the restart, so it's never sent twice.
      try Task.checkCancellation()
    }
  }

  // oxlint-disable-next-line visor/comments -- a sign-in refused while waiting
  /// A refused sign-in counts as back: the new start's sign-ins changed. Whether the session really
  /// ended is `LiveStream`'s to find.
  private func waitForNewBoot(_ url: String, before: String, on client: VisorClient) async throws {
    for _ in 0..<Int(BackendRestart.reconnectWithin / BackendRestart.readEvery) {
      try await Task.sleep(for: BackendRestart.readEvery)

      let boot: BackendStatus?

      do {
        boot = try await client.linkedBackends(only: url).first { $0.url == url }?.backend
      } catch let error as VisorError where error.signedOut {
        return
      } catch {
        continue
      }

      switch BackendRestart.boot(boot, before: before) {
      case .back: return
      case .failed(let error): throw VisorError(status: 0, message: error)
      case .wait: continue
      }
    }

    throw VisorError(status: 0, message: words.timeout)
  }
}
