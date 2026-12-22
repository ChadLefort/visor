#if DEBUG
  import Foundation
  import Synchronization

  // oxlint-disable-next-line visor/comments -- read only by the Mac bench, which counts each visit's requests
  /// The requests every `VisorClient` has made and has open, for the Mac bench to count per visit.
  public enum RequestTally {
    private static let counts = Mutex((on: false, made: 0, open: [(made: Int, task: URLSessionTask)]()))

    public static func start() {
      counts.withLock { $0.on = true }
    }

    public static var made: Int { counts.withLock { $0.made } }

    public static func open(after made: Int) -> [String] {
      counts.withLock { counts in
        counts.open.removeAll { $0.task.state != .running }

        return counts.open.filter { $0.made > made }.map { $0.task.originalRequest?.url?.path() ?? "" }.sorted()
      }
    }

    static func began(_ task: URLSessionTask) {
      let streams =
        task is URLSessionWebSocketTask
        || task.originalRequest?.value(forHTTPHeaderField: "Accept") == "text/event-stream"

      counts.withLock { counts in
        guard counts.on else { return }

        counts.made += 1
        counts.open.removeAll { $0.task.state != .running }

        if !streams { counts.open.append((counts.made, task)) }
      }
    }
  }
#endif
