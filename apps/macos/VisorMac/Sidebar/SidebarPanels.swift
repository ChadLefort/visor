import SwiftUI

enum SidebarPanel {
  static let inset = Space.floatInset
  static let corner: CGFloat = 20
  static let narrow: CGFloat = 340
  static let headerTop = Space.sm
  static let headerRow: CGFloat = 44
  static let header = headerTop + headerRow
  static let footerTile: CGFloat = 44
  static let footerSide = Space.sm
  static let footer = footerTile + 2 * footerSide
  static let headerCenter = headerTop + headerRow / 2
  static let railColumn = PlaceRail.width + 2 * inset
  static let railEdge = PlaceRail.width + inset
  static let wing = UnevenRoundedRectangle(
    topLeadingRadius: 0, bottomLeadingRadius: 0, bottomTrailingRadius: corner, topTrailingRadius: corner,
    style: .continuous)
}

extension EnvironmentValues {
  @Entry var sidebarNarrow = false
}

struct SidebarRailPanel: View {
  @Environment(DrawerWidths.self) private var drawers

  var body: some View {
    let joined = !drawers.slide.isClosed
    let shape = UnevenRoundedRectangle(
      topLeadingRadius: SidebarPanel.corner, bottomLeadingRadius: SidebarPanel.corner,
      bottomTrailingRadius: joined ? 0 : SidebarPanel.corner,
      topTrailingRadius: joined ? 0 : SidebarPanel.corner, style: .continuous)
    let inner = shape.inset(by: 1)

    shape
      .fill(.clear)
      .floatingGlass(WindowLayer.sidebar, in: shape, over: .desktop, past: joined ? .trailing : [])
      .overlay {
        shape.strokeBorder(Palette.text.opacity(0.1)).padding(.trailing, joined ? -1 : 0)
      }
      .overlay {
        inner.subtracting(inner.offset(y: 1)).fill(Palette.text.opacity(0.08)).padding(.trailing, joined ? -1 : 0)
      }
      .clipShape(shape)
      .padding(.leading, SidebarPanel.inset)
      .padding(.vertical, SidebarPanel.inset)
  }
}

struct SidebarWingPanel: View {
  var body: some View {
    let shape = SidebarPanel.wing
    let inner = shape.inset(by: 1)

    shape
      .fill(.clear)
      .floatingGlass(WindowLayer.sidebar, in: shape, over: .desktop, past: .leading)
      .overlay { shape.strokeBorder(Palette.text.opacity(0.1)).padding(.leading, -1) }
      .overlay { inner.subtracting(inner.offset(y: 1)).fill(Palette.text.opacity(0.08)).padding(.leading, -1) }
      .clipShape(shape)
      .padding(.trailing, SidebarPanel.inset)
      .padding(.vertical, SidebarPanel.inset)
  }
}
