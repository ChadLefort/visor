#if DEBUG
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
