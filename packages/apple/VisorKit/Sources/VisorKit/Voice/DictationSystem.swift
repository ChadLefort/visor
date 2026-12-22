extension DictationEngine {
  static var system: String {
    #if os(iOS)
      "iOS"
    #else
      "macOS"
    #endif
  }
}
