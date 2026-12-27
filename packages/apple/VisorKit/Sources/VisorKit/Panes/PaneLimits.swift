import CoreGraphics

public struct PaneLimits: Decodable, Sendable {
  public let panes: Int
  public let phonePanes: Int
  public let foldablePanes: Int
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

  public func refusal(to action: String, beside count: Int) -> String {
    count < panes
      ? "No room to \(action): a pane would be under \(Int(minWidth)) by \(Int(minHeight))."
      : "\(panes) panes is the most."
  }
}
