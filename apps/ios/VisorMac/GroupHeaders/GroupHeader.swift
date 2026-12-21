import SwiftUI

struct GroupHeader<Icon: View>: View {
  let title: String
  let count: Int
  var counting = "chats"
  var tint: Color?
  let closed: Bool
  let fold: (() -> Void)?
  var newChat: (label: String, start: () -> Void)?
  var link: (label: String, run: () -> Void)?
  var edit: (() -> Void)?
  var moves: [HeaderAction] = []
  var lift: HeaderLift?
  var landing: HeaderLanding?
  @ViewBuilder let icon: () -> Icon
  @State private var dragged = false
  @State private var hovered = false

  var body: some View {
    HStack(spacing: Space.sm) {
      Button {
        (fold ?? link?.run)?()
      } label: {
        HStack(spacing: 0) {
          CardTitle(title: title, count: count.formatted(), tint: tint, icon: icon())
          Spacer(minLength: 0)
        }
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .opacity(dragged ? 0.4 : 1)
      .gesture(drag, isEnabled: lift != nil)
      .accessibilityLabel("\(title), \(count) \(counting)")
      .accessibilityValue(fold == nil ? "" : closed ? "Folded" : "Open")
      .accessibilityActions {
        if let edit { Button("Edit project", action: edit) }

        ForEach(moves) { Button($0.label, action: $0.run) }
      }

      if let edit, hovered {
        Button("Edit project", systemImage: "slider.horizontal.3", action: edit)
          .labelStyle(.iconOnly)
          .foregroundStyle(Palette.dim)
          .buttonStyle(HoverRowStyle(radius: 6))
          .hint("Edit project")
      }

      if let link {
        Button(link.label, action: link.run).foregroundStyle(Palette.accent)
      } else if let newChat {
        HeaderButton(title: newChat.label, symbol: "plus", action: newChat.start)
      }
    }
    .buttonStyle(.borderless)
    .font(.system(size: 13))
    .textCase(nil)
    .onHover { hovered = $0 }
    .itemActions {
      if let fold {
        Button(closed ? "Unfold" : "Fold", systemImage: closed ? "chevron.down" : "chevron.right", action: fold)
      }

      if let link { Button(link.label, action: link.run) }

      if let newChat { Button(newChat.label, systemImage: "plus", action: newChat.start) }

      if let edit { Button("Edit project", systemImage: "slider.horizontal.3", action: edit) }

      if !moves.isEmpty {
        Divider()
        ForEach(moves) { Button($0.label, action: $0.run) }
      }
    }
    .headerLanding(landing)
  }

  private var drag: some Gesture {
    DragGesture(minimumDistance: 8, coordinateSpace: .global)
      .onChanged { value in
        dragged = true
        lift?.moved(value.location)
      }
      .onEnded { value in
        _ = lift?.dropped(value.location)
        lift?.moved(nil)
        dragged = false
      }
  }
}
