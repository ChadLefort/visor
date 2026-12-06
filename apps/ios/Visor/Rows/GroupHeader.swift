import SwiftUI

struct HeaderLift {
  let moved: (CGPoint?) -> Void
  let dropped: (CGPoint) -> Void
}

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
  @GestureState private var lifted = false
  @State private var dragged = false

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
      .contentShape(.rect)
      .onTapGesture(perform: fold)
      .gesture(hold)
      .sensoryFeedback(.impact, trigger: lifted) { !$0 && $1 }
      .onChange(of: lifted) { _, now in if !now { lift?.moved(nil) } }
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

  private var hold: some Gesture {
    LongPressGesture(minimumDuration: 0.5)
      .sequenced(before: DragGesture(minimumDistance: 0, coordinateSpace: .global))
      .updating($lifted) { value, state, _ in
        if case .second(true, _) = value { state = true }
      }
      .onChanged { value in
        guard case .second(true, let drag?) = value, let lift, dragged || abs(drag.translation.height) > 8 else {
          return
        }

        dragged = true
        lift.moved(drag.location)
      }
      .onEnded { value in
        defer { dragged = false }

        guard case .second(true, let drag) = value else { return }

        if dragged, let drag, let lift {
          lift.dropped(drag.location)
        } else {
          edit?()
        }
      }
  }
}

extension View {
  func headerPlus() -> some View {
    labelStyle(.iconOnly)
      .font(.body.weight(.semibold))
      .foregroundStyle(Palette.accent)
      .frame(width: 32, height: 32)
      .background(Palette.panel, in: .circle)
      .buttonStyle(.plain)
  }
}
