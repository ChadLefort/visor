import Darwin
import Foundation
import Synchronization

nonisolated enum LocalBackendProcess {
  struct Output: Sendable {
    let exitCode: Int32
    let stdout: Data
    let stderr: Data
    let timedOut: Bool
  }

  private struct State {
    var continuation: CheckedContinuation<Result<Output, any Error>, Never>?
    var pid: pid_t?
    var exitCode: Int32 = -1
    var stdout = Data()
    var stderr = Data()
    var cancelled = false
    var timer: (any DispatchSourceTimer)?
  }

  private final class SharedState: Sendable {
    let lock = Mutex(State())
  }

  static func run(
    executable: URL,
    arguments: [String],
    workingDirectory: URL,
    environment: [String: String],
    timeout: Duration = .seconds(45)
  ) async throws -> Output {
    let shared = SharedState()

    let finish: @Sendable (Result<Output, any Error>) -> Void = { result in
      let continuation = shared.lock.withLock { box -> CheckedContinuation<Result<Output, any Error>, Never>? in
        box.timer?.cancel()
        box.timer = nil
        box.pid = nil

        let pending = box.continuation

        box.continuation = nil

        return pending
      }

      continuation?.resume(returning: result)
    }

    let stop: @Sendable (Bool) -> Void = { timedOut in
      let pid = shared.lock.withLock { box -> pid_t? in
        if !timedOut { box.cancelled = true }

        return box.pid
      }

      if let pid, pid > 0 { kill(pid, SIGTERM) }

      if timedOut {
        finish(.success(Output(exitCode: -1, stdout: Data(), stderr: Data(), timedOut: true)))
      } else {
        finish(.failure(CancellationError()))
      }
    }

    let result = await withTaskCancellationHandler {
      await withCheckedContinuation { continuation in
        let alreadyCancelled = shared.lock.withLock { box -> Bool in
          if box.cancelled { return true }

          box.continuation = continuation

          return false
        }

        if alreadyCancelled {
          continuation.resume(returning: .failure(CancellationError()))

          return
        }

        DispatchQueue.global(qos: .userInitiated).async {
          start(
            executable: executable,
            arguments: arguments,
            workingDirectory: workingDirectory,
            environment: environment,
            timeout: timeout,
            shared: shared,
            finish: finish,
            stop: stop)
        }
      }
    } onCancel: {
      stop(false)
    }

    return try result.get()
  }

  private static func start(
    executable: URL,
    arguments: [String],
    workingDirectory: URL,
    environment: [String: String],
    timeout: Duration,
    shared: SharedState,
    finish: @escaping @Sendable (Result<Output, any Error>) -> Void,
    stop: @escaping @Sendable (Bool) -> Void
  ) {
    let cancelled = shared.lock.withLock { $0.cancelled }

    guard !cancelled else {
      finish(.failure(CancellationError()))

      return
    }

    let process = Process()
    let stdoutPipe = Pipe()
    let stderrPipe = Pipe()

    process.executableURL = executable
    process.arguments = arguments
    process.currentDirectoryURL = workingDirectory
    process.environment = environment
    process.standardInput = FileHandle.nullDevice
    process.standardOutput = stdoutPipe
    process.standardError = stderrPipe

    let group = DispatchGroup()

    group.enter()
    process.terminationHandler = { finished in
      shared.lock.withLock { $0.exitCode = finished.terminationStatus }
      group.leave()
    }

    do {
      try process.run()
    } catch {
      group.leave()
      finish(.failure(error))

      return
    }

    let timer = DispatchSource.makeTimerSource(queue: DispatchQueue.global(qos: .utility))
    let seconds = max(1, Int(timeout.components.seconds))

    timer.schedule(deadline: .now() + .seconds(seconds))
    timer.setEventHandler { stop(true) }

    let aborted = shared.lock.withLock { box -> Bool in
      if box.cancelled { return true }

      box.pid = process.processIdentifier
      box.timer = timer

      return false
    }

    if aborted {
      timer.cancel()
      if process.isRunning { process.terminate() }
      finish(.failure(CancellationError()))

      return
    }

    timer.resume()

    try? stdoutPipe.fileHandleForWriting.close()
    try? stderrPipe.fileHandleForWriting.close()

    let stdoutHandle = stdoutPipe.fileHandleForReading
    let stderrHandle = stderrPipe.fileHandleForReading

    group.enter()
    DispatchQueue.global(qos: .utility).async {
      let data = (try? stdoutHandle.readToEnd()) ?? Data()

      shared.lock.withLock { $0.stdout = data }
      group.leave()
    }

    group.enter()
    DispatchQueue.global(qos: .utility).async {
      let data = (try? stderrHandle.readToEnd()) ?? Data()

      shared.lock.withLock { $0.stderr = data }
      group.leave()
    }

    group.notify(queue: DispatchQueue.global(qos: .userInitiated)) {
      let output = shared.lock.withLock { box in
        Output(exitCode: box.exitCode, stdout: box.stdout, stderr: box.stderr, timedOut: false)
      }

      finish(.success(output))
    }
  }
}
