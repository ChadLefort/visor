#if DEBUG
  /// Counts view bodies by name while a bench sample records (`BenchMeter`): views call `body(_:)` from their
  /// bodies, and nothing is counted between samples.
  enum HitchMeter {
    private static var bodies: [String: Int]?

    static func body(_ name: String) {
      bodies?[name, default: 0] += 1
    }

    static func startCounting() {
      bodies = [:]
    }

    static func stopCounting() -> [String: Int] {
      defer { bodies = nil }

      return bodies ?? [:]
    }
  }
#endif
