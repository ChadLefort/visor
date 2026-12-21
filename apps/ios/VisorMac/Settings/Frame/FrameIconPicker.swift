import SwiftUI
import VisorKit

struct FrameIconPicker: View {
  let value: String?
  var label: String? = "Icon"
  var hint: String?
  let onChange: (String?) -> Void
  @State private var open = false
  @State private var query = ""
  @State private var highlighted: String?

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      if let label {
        Text(label).font(.system(size: 12)).foregroundStyle(Palette.dim)
      }

      HStack(spacing: Space.xs) {
        Button {
          query = ""
          highlighted = value ?? FrameEditor.findIcons("").first?.name
          open.toggle()
        } label: {
          PopUpLabel {
            HStack(spacing: 6) {
              Group {
                if let value {
                  FrameIconView(name: value, size: 14)
                } else {
                  Image(systemName: "circle.dashed").font(.system(size: 14))
                }
              }
              .foregroundStyle(Palette.muted)

              Text(value.map(FrameEditor.iconLabel) ?? "Search icons")
                .foregroundStyle(value == nil ? Palette.dim : Palette.text)
            }
          }
        }
        .buttonStyle(.plain)
        .anchoredPopover(isPresented: $open, arrowEdge: .bottom) {
          FrameIconSearchPopover(
            selected: value,
            query: $query,
            highlighted: $highlighted,
            onPick: { picked in
              open = false
              if picked != value { onChange(picked) }
            },
            onClose: { open = false }
          )
        }

        if value != nil {
          Button("Remove icon", systemImage: "xmark") {
            onChange(nil)
          }
          .labelStyle(.iconOnly)
          .font(.system(size: 11, weight: .semibold))
          .frame(width: 24, height: 24)
          .buttonStyle(QuietButtonStyle())
          .hint("Remove icon")
        }
      }

      if let hint {
        Text(hint)
          .font(.system(size: 12))
          .foregroundStyle(Palette.dim)
          .fixedSize(horizontal: false, vertical: true)
      }
    }
  }
}

struct FrameRoomIconButton: View {
  let roomName: String
  let shownIcon: String?
  let customIcon: String?
  let onChange: (String?) -> Void
  @State private var open = false
  @State private var query = ""
  @State private var highlighted: String?

  var body: some View {
    Button {
      query = ""
      highlighted = customIcon ?? FrameEditor.findIcons("").first?.name
      open.toggle()
    } label: {
      Group {
        if let shownIcon {
          FrameIconView(name: shownIcon, size: 16)
        } else {
          Image(systemName: "circle.dashed").font(.system(size: 16))
        }
      }
      .frame(width: 32, height: 32)
    }
    .buttonStyle(QuietButtonStyle(selected: open))
    .accessibilityLabel("Icon for \(roomName)")
    .anchoredPopover(isPresented: $open, arrowEdge: .bottom) {
      FrameIconSearchPopover(
        selected: customIcon,
        query: $query,
        highlighted: $highlighted,
        onPick: { picked in
          open = false
          if picked != customIcon { onChange(picked) }
        },
        onClose: { open = false }
      )
    }
  }
}

private struct FrameIconSearchPopover: View {
  let selected: String?
  @Binding var query: String
  @Binding var highlighted: String?
  let onPick: (String) -> Void
  let onClose: () -> Void

  var body: some View {
    let found = FrameEditor.findIcons(query)
    let ids = found.map(\.name)

    VStack(spacing: 0) {
      PopoverSearchField(prompt: "Search icons", text: $query, width: 260)
      PopoverSeparator()

      PopoverPanel(width: 260, maxHeight: 320) {
        if found.isEmpty {
          PopoverNote("No icon matches that.")
        } else {
          ForEach(found) { icon in
            iconRow(icon)
          }
        }
      }
    }
    .popoverKeys(ids, highlighted: $highlighted, close: onClose, choose: onPick)
    .onChange(of: query) { _, next in
      highlighted = FrameEditor.findIcons(next).first?.name
    }
  }

  private func iconRow(_ icon: FrameIconSpec) -> some View {
    PopoverRow(
      icon.label,
      selected: icon.name == selected,
      highlighted: icon.name == highlighted,
      action: { onPick(icon.name) },
      lead: { FrameIconView(name: icon.name, size: 16).foregroundStyle(Palette.muted) }
    )
  }
}
