public struct DesktopLayout: Decodable, Sendable {
  public struct HomeGridSize: Decodable, Sendable {
    public let row: Double
    public let gap: Double
    public let wide: Double
    public let widest: Double
  }

  public let pageWidth: Double
  public let mainRoom: Double
  public let conversationRoom: Double
  public let home: HomeGridSize
  public let page: Double
  public let pageWide: Double
  public let asideBreakpoint: Double
  public let jiraColumn: Double
  public let selectionShare: Double

  public static var shared: DesktopLayout { Contract.shared.desktopLayout }
}
