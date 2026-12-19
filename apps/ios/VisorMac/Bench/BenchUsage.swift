#if DEBUG
  import Foundation

  enum BenchUsage {
    // oxlint-disable-next-line visor/comments -- the kernel start time predates dyld
    /// Milliseconds since the kernel started the process, before dyld loaded anything.
    static var sinceLaunch: Double {
      var process = kinfo_proc()
      var size = MemoryLayout<kinfo_proc>.stride
      var name = [CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()]
      var now = timeval()

      sysctl(&name, UInt32(name.count), &process, &size, nil, 0)
      gettimeofday(&now, nil)

      return milliseconds(now) - milliseconds(process.kp_proc.p_un.__p_starttime)
    }

    static var cpu: Double {
      var usage = rusage()

      getrusage(RUSAGE_SELF, &usage)

      return milliseconds(usage.ru_utime) + milliseconds(usage.ru_stime)
    }

    // oxlint-disable-next-line visor/comments -- proc_pid_rusage package idle wakeups are 0 on Apple silicon
    /// The kernel's other count, of package idle wakeups, stays 0 on Apple silicon.
    static var wakeups: Double { Double(counted.ri_interrupt_wkups) }

    // oxlint-disable-next-line visor/comments -- ri_phys_footprint is Activity Monitor's Memory column
    /// The bytes Activity Monitor shows as Memory: what the process dirtied, compressed pages included.
    static var footprint: Double { Double(counted.ri_phys_footprint) }

    static var peakFootprint: Double { Double(counted.ri_lifetime_max_phys_footprint) }

    private static var counted: rusage_info_v4 {
      var info = rusage_info_v4()

      _ = withUnsafeMutablePointer(to: &info) {
        $0.withMemoryRebound(to: rusage_info_t?.self, capacity: 1) { proc_pid_rusage(getpid(), RUSAGE_INFO_V4, $0) }
      }

      return info
    }

    private static func milliseconds(_ time: timeval) -> Double {
      Double(time.tv_sec) * 1000 + Double(time.tv_usec) / 1000
    }
  }
#endif
