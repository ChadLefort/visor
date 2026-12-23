import SwiftUI
import VisorKit

extension EnvironmentValues {
  @Entry var homeCardRows = 6
  @Entry var homeCardRoom = HomeRoom.height(6)
  @Entry var inspectedContainer: Binding<ContainerItem?>?
}

extension EnvironmentValues {
  @Entry var homeCardEditing = false
}

enum HomeRoom {
  static let padding = Space.lg
  static let side = Space.lg
  static let header: CGFloat = 22
  static let removeButton: CGFloat = 20
  static let space = Space.sm
  static let gap = Space.xxs
  static let row: CGFloat = 34
  static let tall: CGFloat = 52
  static let todo: CGFloat = 38
  static let text: CGFloat = 14
  static let detail: CGFloat = 12

  static func height(_ rows: Int) -> CGFloat { room(HomeGridLayout.height(rows)) }

  static func room(_ card: CGFloat) -> CGFloat { max(0, card - padding * 2 - header - space) }

  static func fits(_ each: CGFloat, in room: CGFloat, gap: CGFloat = gap) -> Int {
    max(0, Int((room + gap) / (each + gap)))
  }
}

struct HomeCardFrame<Trailing: View, Content: View>: View {
  @Environment(\.homeCardRows) private var rows
  @Environment(\.homeCardEditing) private var editing
  let kind: HomeCard.Kind
  let title: String
  let trailing: Trailing
  let content: Content

  init(
    kind: HomeCard.Kind, title: String? = nil, @ViewBuilder trailing: () -> Trailing,
    @ViewBuilder content: () -> Content
  ) {
    self.kind = kind
    self.title = title ?? kind.title
    self.trailing = trailing()
    self.content = content()
  }

  var body: some View {
    VStack(alignment: .leading, spacing: HomeRoom.space) {
      HStack(spacing: Space.sm) {
        Label {
          Text(title).lineLimit(1).accessibilityAddTraits(.isHeader)
        } icon: {
          Image(systemName: kind.symbol).font(.system(size: 14)).frame(width: 16).accessibilityHidden(true)
        }
        .labelStyle(HomeCardTitleStyle())
        .font(.system(size: HomeRoom.text, weight: .semibold))
        .foregroundStyle(Palette.muted)

        Spacer(minLength: 0)

        if editing {
          Color.clear.frame(width: HomeRoom.removeButton)
        } else {
          trailing.font(.system(size: HomeRoom.text))
        }
      }
      .frame(height: HomeRoom.header)

      if rows > 1 {
        content.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      }
    }
    .padding(.horizontal, HomeRoom.side)
    .padding(.vertical, rows > 1 ? HomeRoom.padding : Space.xs)
    .frame(minWidth: 0, maxWidth: .infinity, minHeight: 0, maxHeight: .infinity, alignment: .topLeading)
    .boardCard()
    .background { Color.clear.controlGlass(in: Self.shape, interactive: false).clipShape(Self.shape) }
  }

  private static var shape: RoundedRectangle { RoundedRectangle(cornerRadius: CardLook.radius, style: .continuous) }
}

private struct HomeCardTitleStyle: LabelStyle {
  func makeBody(configuration: Configuration) -> some View {
    HStack(spacing: Space.xs) {
      configuration.icon
      configuration.title
    }
  }
}

struct HomeCardLink: View {
  @Environment(AppModel.self) private var app
  let label: String
  let route: Route

  var body: some View {
    Button(label) { app.show([route]) }
      .buttonStyle(.plain)
      .foregroundStyle(Palette.accent)
      .pointerStyle(.link)
      .fixedSize()
  }
}

struct HomeEmpty<Action: View>: View {
  let symbol: String
  let title: String
  var detail: String?
  @ViewBuilder var action: Action

  var body: some View {
    ViewThatFits(in: .vertical) {
      VStack(spacing: 10) {
        Image(systemName: symbol).font(.system(size: 22)).foregroundStyle(Palette.accent)
          .frame(width: 52, height: 52)
          .background(Palette.accentSoft, in: .rect(cornerRadius: 16))
        words
        action
      }

      words
      Text(title).font(.body.weight(.semibold)).foregroundStyle(Palette.text).lineLimit(1)
      Color.clear
    }
    .multilineTextAlignment(.center)
    .padding(Space.panelPadding)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }

  private var words: some View {
    VStack(spacing: Space.xxs) {
      Text(title).font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.text)
      if let detail { Text(detail).font(.system(size: 13)).foregroundStyle(Palette.dim) }
    }
  }
}

extension HomeEmpty where Action == EmptyView {
  init(symbol: String, title: String, detail: String? = nil) {
    self.init(symbol: symbol, title: title, detail: detail) { EmptyView() }
  }
}

struct HomeRow<Leading: View, Trailing: View>: View {
  let title: String
  var strong = false
  var color = Palette.text
  let action: () -> Void
  @ViewBuilder let leading: Leading
  @ViewBuilder let trailing: Trailing

  var body: some View {
    Button(action: action) {
      HStack(spacing: Space.xs) {
        leading
        Text(title).font(.system(size: HomeRoom.text, weight: strong ? .semibold : .regular))
          .foregroundStyle(color)
          .lineLimit(1)
        Spacer(minLength: Space.xs)
        trailing.font(.system(size: HomeRoom.detail)).foregroundStyle(Palette.dim).lineLimit(1).fixedSize()
      }
      .padding(.horizontal, HomeRoom.side)
      .frame(height: HomeRoom.row)
    }
    .buttonStyle(HoverRowStyle())
    .padding(.horizontal, -HomeRoom.side)
    .help(title)
  }
}
