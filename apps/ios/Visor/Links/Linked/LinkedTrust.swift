extension LinkedGroup {
  static func untrusted(_ name: String) -> String {
    #if canImport(UIKit)
      "This iPhone doesn't trust \(name)'s certificate yet. On \(name), open Settings, Sharing, Add a phone, and "
        + "install Visor's certificate."
    #else
      "This Mac doesn't trust \(name)'s certificate yet."
    #endif
  }
}
