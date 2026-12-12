import SwiftUI

struct HeaderLift {
  let moved: (CGPoint?) -> Void
  let dropped: (CGPoint) -> Bool
}

nonisolated let headerPlusSize: CGFloat = 32

struct HeaderAction: Identifiable {
  let label: String
  let run: () -> Void

  var id: String { label }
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
        Image(systemName: "chevron.down")
          .font(.caption.weight(.bold))
          .rotationEffect(.degrees(closed ? -90 : 0))
        icon()
        Text(title).lineLimit(1)
        Text("\(count)").font(.caption.weight(.semibold)).padding(.horizontal, 7).padding(.vertical, 2)
          .background(tint?.opacity(0.18) ?? Palette.panelLight, in: .capsule)
        Spacer(minLength: 0)
      }
      // oxlint-disable-next-line visor/comments
      // Fading a row that holds a Menu ends the hold's touch, so only the label fades.
      .opacity(dragged ? 0.4 : 1)
      .sensoryFeedback(.success, trigger: landed)
      .overlay { ScrollHold(duration: .milliseconds(500), tapped: fold, changed: hold) }
      .accessibilityElement(children: .ignore)
      .accessibilityLabel("\(title), \(count) \(counting)")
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

extension View {
  func headerPlus() -> some View {
    labelStyle(.iconOnly)
      .font(.body.weight(.semibold))
      .foregroundStyle(Palette.accent)
      .frame(width: headerPlusSize, height: headerPlusSize)
      .background(Palette.panel, in: .circle)
      .buttonStyle(.plain)
  }
}
