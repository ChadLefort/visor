import SwiftUI

enum GithubAside {
  static func width(in pane: CGFloat) -> CGFloat { min(max(pane * 0.27, DeskColumns.aside), 600) }
}
