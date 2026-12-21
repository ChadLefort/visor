import SwiftUI

// oxlint-disable-next-line visor/comments -- a SwiftUI List masks rows and drops drags on iOS
/// Every list of swipeable rows scrolls in this rather than a `List`: a `List` masks each row to its card, which
/// cuts a swiped row square at the card's edge, and its rows' drop destinations never receive a drag on iOS.
struct CardList<Content: View>: View {
  @ViewBuilder let content: Content

  var body: some View {
    ScrollView {
      LazyVStack(alignment: .leading, spacing: 0) {
        content
      }
      .padding(.horizontal, 16)
      .padding(.bottom, 24)
    }
    .swipeActionsContainer()
    .scrollEdgeFades()
    .screenBackground()
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI's clip would cut a swiped row at the card's edge
/// Each row draws its own share of the card, so a swiped row slides out whole as a pill, and the rows beside it
/// round the corners that face it and hide the dividers between them.
struct SwipeCard<Content: View>: View {
  var color = Palette.panel
  var inset: CGFloat = 52
  @ViewBuilder let content: Content
  @State private var swiped: Subview.ID?

  var body: some View {
    VStack(spacing: 0) {
      Group(subviews: content) { rows in
        ForEach(rows) { row in
          let index = rows.firstIndex { $0.id == row.id } ?? rows.startIndex
          let above = index > rows.startIndex ? rows[index - 1].id : nil
          let below = index < rows.endIndex - 1 ? rows[index + 1].id : nil
          let corners = corners(first: above == nil || above == swiped, last: below == nil || below == swiped)

          if let above {
            Divider().overlay(Palette.border).padding(.leading, inset).background(color)
              .opacity(swiped == above || swiped == row.id ? 0 : 1)
          }

          row
            .environment(\.rowCorners, corners)
            .onPreferenceChange(SwipeOpenKey.self) { [swiped = $swiped, id = row.id] open in
              if open {
                swiped.wrappedValue = id
              } else if swiped.wrappedValue == id {
                swiped.wrappedValue = nil
              }
            }
            .backgroundPreferenceValue(SwipeOpenKey.self) { open in
              if !open { UnevenRoundedRectangle(cornerRadii: corners).fill(color) }
            }
        }
      }
    }
    .environment(\.cardColor, color)
    .animation(.snappy, value: swiped)
    .padding(.top, 20)
  }

  private func corners(first: Bool, last: Bool) -> RectangleCornerRadii {
    let corner = SwipeRowPanel.corner

    return RectangleCornerRadii(
      topLeading: first ? corner : 0, bottomLeading: last ? corner : 0, bottomTrailing: last ? corner : 0,
      topTrailing: first ? corner : 0)
  }
}

struct CardRowStyle: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label.cardRowSurface(pressed: configuration.isPressed)
  }
}

private struct CardRowSurface: ViewModifier {
  let pressed: Bool
  @Environment(\.cardColor) private var color

  func body(content: Content) -> some View {
    content
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(.horizontal, 16)
      .padding(.vertical, 11)
      .frame(minHeight: 52)
      .background(SwipeRowPanel(color: pressed ? Palette.active : color))
      .contentShape(.rect)
      .contextMenuShape(.rect(cornerRadius: SwipeRowPanel.corner))
      .contentShape(.dragPreview, .rect(cornerRadius: SwipeRowPanel.corner))
  }
}

extension View {
  // oxlint-disable-next-line visor/comments -- a context menu's lift shows what's behind a row's corners
  /// A row's own panel, which its long-press menu and its drag lift as a card with the list's rounded
  /// corners, so none of the screen behind shows at the corners.
  func cardRowSurface(pressed: Bool = false) -> some View {
    modifier(CardRowSurface(pressed: pressed))
  }

  func cardHeader() -> some View {
    padding(.horizontal, 16).padding(.top, 28)
  }

  func cardTitle() -> some View {
    font(.subheadline.weight(.semibold)).foregroundStyle(Palette.muted).cardHeader()
  }

  func cardFooter() -> some View {
    font(.footnote).foregroundStyle(Palette.muted).padding(.horizontal, 16).padding(.top, 8)
  }
}

struct RowChevron: View {
  var body: some View {
    Image(systemName: "chevron.right")
      .font(.footnote.weight(.semibold))
      .foregroundStyle(Palette.dim)
      .accessibilityHidden(true)
  }
}

extension EnvironmentValues {
  @Entry fileprivate var cardColor = Palette.panel
}
