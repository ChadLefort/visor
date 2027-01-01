import SwiftUI

struct ListPage<Content: View>: View {
  @ViewBuilder let content: Content

  var body: some View {
    CardList { content }
  }
}

struct RowGroup<Content: View>: View {
  let inset: CGFloat
  @ViewBuilder let content: Content

  var body: some View {
    SwipeCard(inset: inset) { content }
  }
}

typealias ListRowStyle = CardRowStyle

extension View {
  func listHeader() -> some View {
    cardHeader()
  }

  func listRowSurface() -> some View {
    cardRowSurface()
  }

  func listTitle() -> some View {
    cardTitle()
  }
}

struct GroupHeader<Icon: View>: View {
  let title: String
  let count: Int
  var counting = "chats"
  var tint: Color?
  let closed: Bool
  let fold: () -> Void
  var newChat: (label: String, start: () -> Void)?
  var edit: (() -> Void)?
  var moves: [HeaderAction] = []
  var lift: HeaderLift?
  var landing: HeaderLanding?
  @ViewBuilder let icon: () -> Icon
  @State private var held: CGPoint?
  @State private var dragged = false
  @State private var landed = 0

  var body: some View {
    HStack(spacing: 8) {
      HStack(spacing: 8) {
        icon()
        HeadingWords(title: title, count: count)
        FoldChevron(open: !closed)
        Spacer(minLength: 0)
      }
      // oxlint-disable-next-line visor/comments -- fading a view that holds a SwiftUI Menu ends the hold's touch, so only the label fades
      .opacity(dragged ? 0.4 : 1)
      .sensoryFeedback(.success, trigger: landed)
      .overlay { ScrollHold(duration: .milliseconds(500), tapped: fold, changed: hold) }
      .accessibilityElement(children: .ignore)
      .accessibilityLabel("\(title), \(count) \(count == 1 ? String(counting.dropLast()) : counting)")
      .accessibilityValue(closed ? "Folded" : "Open")
      .accessibilityAddTraits(.isButton)
      .accessibilityAction(.default, fold)
      .accessibilityActions {
        if let edit { Button("Edit project", action: edit) }

        ForEach(moves) { Button($0.label, action: $0.run) }
      }

      if let newChat {
        Button(newChat.label, systemImage: "plus", action: newChat.start).headerPlus()
      }
    }
    .font(.subheadline.weight(.semibold))
    .foregroundStyle(Palette.muted)
    .textCase(nil)
    .headerLanding(landing)
    .background {
      if let tint {
        RoundedRectangle(cornerRadius: Space.md, style: .continuous).fill(tint.opacity(0.14))
          .padding(.horizontal, -Space.md).padding(.vertical, -Space.headingGap)
      }
    }
  }

  private func hold(_ state: UIGestureRecognizer.State, at point: CGPoint) {
    switch state {
    case .began:
      held = point
    case .changed:
      guard let lift, let held, dragged || abs(point.y - held.y) > 8 else { return }

      dragged = true
      lift.moved(point)
    case .ended:
      if !dragged {
        edit?()
      } else if lift?.dropped(point) == true {
        landed += 1
      }

      letGo()
    default:
      letGo()
    }
  }

  private func letGo() {
    lift?.moved(nil)
    held = nil
    dragged = false
  }
}

extension GroupHeader where Icon == EmptyView {
  init(
    title: String, count: Int, counting: String = "chats", closed: Bool, fold: @escaping () -> Void,
    newChat: (label: String, start: () -> Void)? = nil
  ) {
    self.init(title: title, count: count, counting: counting, closed: closed, fold: fold, newChat: newChat) {
      EmptyView()
    }
  }
}
