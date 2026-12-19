import SwiftUI

struct ProgressSection<Title: View, Content: View>: View {
  let label: String
  let active: [String]
  let pane: CGFloat
  @ViewBuilder let title: Title
  @ViewBuilder let content: Content
  @State private var open = false
  @State private var closedOver: Set<String>?
  @State private var rows: CGFloat = 0
  @State private var more = ProgressMore()

  var body: some View {
    if closedOver.map({ !Set(active).isSubset(of: $0) }) ?? true {
      VStack(alignment: .leading, spacing: 2) {
        heading

        if open { list }
      }
      .font(.system(size: 16))
      .padding(.horizontal, Space.lg)
      .padding(.vertical, 6)
      .controlGlass(in: RoundedRectangle(cornerRadius: ComposerLook.radius, style: .continuous))
      #if DEBUG
        .showsForCapture("progress") { open = true }
      #endif
    }
  }

  private var heading: some View {
    HStack(spacing: Space.xxs) {
      Button {
        DeskMotion.panel { open.toggle() }
      } label: {
        HStack(spacing: 6) {
          Image(systemName: "chevron.right")
            .font(.system(size: 11, weight: .semibold))
            .rotationEffect(.degrees(open ? 90 : 0))

          title
          Spacer(minLength: 0)
        }
        .font(.system(size: 16, weight: .medium))
        .foregroundStyle(Palette.blue)
        .frame(minHeight: 32)
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityLabel(label)
      .accessibilityValue(open ? "Shown" : "Folded")

      Button("Close \(label)", systemImage: "xmark") { DeskMotion.panel { closedOver = Set(active) } }
        .labelStyle(.iconOnly)
        .font(.system(size: 11, weight: .semibold))
        .buttonStyle(DrawerToolStyle(size: 28))
        .help("Close \(label)")
    }
  }

  private var list: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 0) { content }
        .onGeometryChange(for: CGFloat.self) {
          $0.size.height
        } action: {
          rows = $0
        }
    }
    .scrollIndicators(.automatic)
    .frame(height: min(rows, ProgressMore.tallest(in: pane)))
    .onScrollGeometryChange(for: ProgressMore.self) {
      ProgressMore($0)
    } action: { _, now in
      more = now
    }
    .mask {
      VStack(spacing: 0) {
        LinearGradient(colors: [.clear, .black], startPoint: .top, endPoint: .bottom)
          .frame(height: more.before ? ProgressMore.fade : 0)

        Color.black

        LinearGradient(colors: [.black, .clear], startPoint: .top, endPoint: .bottom)
          .frame(height: more.after ? ProgressMore.fade : 0)
      }
    }
  }
}

private struct ProgressMore: Equatable {
  static let fade = Space.xl
  var before = false
  var after = false

  static func tallest(in pane: CGFloat) -> CGFloat { min(pane * 0.34, 340) }
}

extension ProgressMore {
  init(_ scroll: ScrollGeometry) {
    before = scroll.contentOffset.y > 0.5
    after = scroll.contentSize.height - scroll.contentOffset.y - scroll.containerSize.height > 0.5
  }
}
