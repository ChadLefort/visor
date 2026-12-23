#if DEBUG
  import Foundation
  import IOKit

  // oxlint-disable-next-line visor/comments -- WindowServer runs as another user, whose times only the setuid ps may read
  /// WindowServer's CPU time, read through `ps`, and the GPU's use, sampled ten times a second.
  final class BenchRenderServer {
    private var timer: Timer?
    private var uses: [Double] = []

    init() throws {
      let timer = Timer(timeInterval: 0.1, repeats: true) { [weak self] _ in
        MainActor.assumeIsolated {
          if let use = Self.gpuUse { self?.uses.append(use) }
        }
      }

      RunLoop.main.add(timer, forMode: .common)
      self.timer = timer
    }

    func stop() -> Double {
      timer?.invalidate()
      timer = nil

      return uses.isEmpty ? 0 : uses.reduce(0, +) / Double(uses.count)
    }

    var cpu: Double {
      get throws {
        let process = Process()
        let output = Pipe()

        process.executableURL = URL(filePath: "/bin/ps")
        process.arguments = ["-axco", "time=,command="]
        process.standardOutput = output
        try process.run()

        let listed = String(decoding: output.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)

        guard let line = listed.split(separator: "\n").first(where: { $0.hasSuffix("WindowServer") }),
          let time = line.split(separator: " ").first
        else { throw BenchFailure("ps listed no WindowServer.") }

        return time.split(separator: ":").reduce(0.0) { $0 * 60 + (Double($1) ?? 0) } * 1000
      }
    }

    private static var gpuUse: Double? {
      var iterator: io_iterator_t = 0

      guard
        IOServiceGetMatchingServices(kIOMainPortDefault, IOServiceMatching("IOAccelerator"), &iterator) == KERN_SUCCESS
      else { return nil }

      defer { IOObjectRelease(iterator) }

      let service = IOIteratorNext(iterator)

      guard service != 0 else { return nil }

      defer { IOObjectRelease(service) }

      let counted =
        IORegistryEntryCreateCFProperty(service, "PerformanceStatistics" as CFString, kCFAllocatorDefault, 0)?
        .takeRetainedValue() as? [String: Any]

      return (counted?["Device Utilization %"] as? NSNumber)?.doubleValue
    }
  }
#endif
