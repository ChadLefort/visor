#if DEBUG
  import Foundation

  enum BenchUsage {
    static var cpu: Double {
      var usage = rusage()

      getrusage(RUSAGE_SELF, &usage)

      return milliseconds(usage.ru_utime) + milliseconds(usage.ru_stime)
    }

    /// The CPU time of the thread that asks, the main one.
    static var main: Double { Double(clock_gettime_nsec_np(CLOCK_THREAD_CPUTIME_ID)) / 1_000_000 }

    // oxlint-disable-next-line visor/comments -- proc_pid_rusage package idle wakeups are 0 on Apple silicon
    /// The kernel's other count, of package idle wakeups, stays 0 on Apple silicon.
    static var wakeups: Double { Double(counted.ri_interrupt_wkups) }

    // oxlint-disable-next-line visor/comments -- ri_phys_footprint is Activity Monitor's Memory column
    /// The bytes Activity Monitor shows as Memory: what the process dirtied, compressed pages included.
    static var footprint: Double { Double(counted.ri_phys_footprint) }

    static var peakFootprint: Double { Double(counted.ri_lifetime_max_phys_footprint) }

    // oxlint-disable-next-line visor/comments -- Chromium's helpers are the app's children
    /// The memory of each process the app started that still runs.
    static var helpers: [Double] {
      var children = [pid_t](repeating: 0, count: 256)
      let count = proc_listchildpids(getpid(), &children, Int32(MemoryLayout<pid_t>.stride * children.count))

      return children.prefix(Int(max(count, 0))).map { Double(counted($0).ri_phys_footprint) }
    }

    private static var counted: rusage_info_v4 { counted(getpid()) }

    private static func counted(_ process: pid_t) -> rusage_info_v4 {
      var info = rusage_info_v4()

      _ = withUnsafeMutablePointer(to: &info) {
        $0.withMemoryRebound(to: rusage_info_t?.self, capacity: 1) { proc_pid_rusage(process, RUSAGE_INFO_V4, $0) }
      }

      return info
    }

    private static func milliseconds(_ time: timeval) -> Double {
      Double(time.tv_sec) * 1000 + Double(time.tv_usec) / 1000
    }
  }
#endif
