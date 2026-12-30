public struct SidebarWidths: Codable, Sendable, Hashable {
  public let navigation: Int
  public let details: Int

  public init(navigation: Int, details: Int) {
    self.navigation = navigation
    self.details = details
  }
}
