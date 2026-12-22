import CoreGraphics

public struct PaneLimits: Decodable, Sendable {
  public let panes: Int
  public let workspaces: Int
  public let minWidth: Double
  public let minHeight: Double
  public let floating: Int
  public let floatingMinWidth: Double
  public let floatingMinHeight: Double
  public let workspaceName: Int

  public static var shared: PaneLimits { Contract.shared.paneLimits }

  public var least: CGSize { CGSize(width: minWidth, height: minHeight) }

  public var leastFloating: CGSize { CGSize(width: floatingMinWidth, height: floatingMinHeight) }
}
