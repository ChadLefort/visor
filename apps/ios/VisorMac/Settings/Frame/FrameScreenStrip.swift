import SwiftUI
import VisorKit

struct FrameScreenStrip: View {
  let layout: FrameLayout
  let night: FrameNight
  let photo: NSImage?
  let screen: String
  let page: Int
  let onScreen: (String, Int) -> Void
  let onLayout: (FrameLayout, String) -> Void
  let onAddTab: () -> Void
  @State private var reorder = Reorder()
  @State private var stripWidth: CGFloat = 1280

  private var compact: Bool { stripWidth < 1180 }
  private var thumbWidth: CGFloat { compact ? 86 : 112 }
  private var thumbHeight: CGFloat { thumbWidth * 10 / 16 }
  private var pillTopOffset: CGFloat { thumbHeight / 2 - 10 + 7 }

  var body: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(alignment: .top, spacing: compact ? 8 : 12) {
        otherScreenButton(
          selected: screen == FrameEditor.idleScreen,
          label: "Photos",
          action: { onScreen(FrameEditor.idleScreen, 0) }
        ) {
          shotView(
            selected: screen == FrameEditor.idleScreen,
            thumb: FrameScreenThumb(cards: layout.idle, header: false, kind: .photos, photo: photo),
            name: HStack(spacing: 5) {
              Image(systemName: "photo").font(.system(size: 12))
              Text("Photos")
            }
          )
        }
        .padding(.top, 7)

        pill("Tap").padding(.top, pillTopOffset)

        tabsGroup

        idleAfterPill.padding(.top, pillTopOffset)

        Spacer(minLength: compact ? 8 : 16)

        pill(
          night.start == night.end
            ? "No night"
            : "\(FrameFormatting.clockLabel(night.start)) to \(FrameFormatting.clockLabel(night.end))"
        )
        .padding(.top, pillTopOffset)

        otherScreenButton(
          selected: screen == FrameEditor.nightScreen,
          label: "Night",
          action: { onScreen(FrameEditor.nightScreen, 0) }
        ) {
          shotView(
            selected: screen == FrameEditor.nightScreen,
            thumb: FrameScreenThumb(cards: [], header: false, kind: .night),
            name: HStack(spacing: 5) {
              Image(systemName: "moon").font(.system(size: 12))
              Text("Night")
            }
          )
        }
        .padding(.top, 7)
      }
      .padding(.horizontal, compact ? 14 : 20)
      .padding(.vertical, 8)
      .frame(minWidth: max(0, stripWidth), alignment: .leading)
    }
    .frame(height: compact ? 128 : 146)
    .onGeometryChange(for: CGFloat.self) {
      $0.size.width
    } action: {
      stripWidth = $0
    }
    .overlay(alignment: .bottom) {
      Rectangle().fill(Palette.borderSubtle).frame(height: 1)
    }
  }

  private var tabsGroup: some View {
    let orderedTabs = reorder.arranged(layout.tabs, id: \.id)

    return HStack(alignment: .top, spacing: compact ? 8 : 10) {
      HStack(alignment: .top, spacing: compact ? 8 : 10) {
        ForEach(orderedTabs) { tab in
          tabStripItem(tab)
        }
      }
      .reorderArea(reorder, order: layout.tabs.map(\.id), axis: .horizontal) { nextOrder in
        commitTabReorder(nextOrder)
      }

      addTabButton
    }
    .padding(.horizontal, compact ? 8 : 10)
    .padding(.vertical, 6)
    .overlay(
      RoundedRectangle(cornerRadius: 12)
        .strokeBorder(Palette.border, style: StrokeStyle(lineWidth: 1, dash: [4, 4]))
    )
  }

  private func tabStripItem(_ tab: FrameScreen) -> some View {
    FrameStripTabItem(
      tab: tab,
      selected: tab.id == screen,
      page: page,
      thumbWidth: thumbWidth,
      thumbHeight: thumbHeight,
      onSelect: { onScreen(tab.id, 0) },
      onSelectPage: { at in onScreen(tab.id, at) },
      onAddPage: {
        onLayout(
          FrameEditor.addPage(layout, screen: tab.id),
          "Added page \(tab.pages.count + 1) to \(tab.title)."
        )
        onScreen(tab.id, tab.pages.count)
      }
    )
    .reorderItem(tab.id, disabled: layout.tabs.count <= 1)
  }

  private func commitTabReorder(_ nextOrder: [String]) {
    let byId = Dictionary(uniqueKeysWithValues: layout.tabs.map { ($0.id, $0) })
    let reordered = nextOrder.compactMap { byId[$0] }
    guard reordered.count == layout.tabs.count, reordered.map(\.id) != layout.tabs.map(\.id) else { return }

    var next = layout
    next.tabs = reordered

    let movedIndex = reordered.indices.first { reordered[$0].id != layout.tabs[$0].id } ?? 0
    let moved = reordered[movedIndex]
    onLayout(next, "Moved \(moved.title) to tab \(movedIndex + 1).")
  }

  private var addTabButton: some View {
    let disabled = layout.tabs.count >= FrameRules.server.limits.tabs

    return Button(action: onAddTab) {
      VStack(alignment: .leading, spacing: 5) {
        RoundedRectangle(cornerRadius: 8)
          .strokeBorder(Palette.border, style: StrokeStyle(lineWidth: 1, dash: [4, 4]))
          .frame(width: thumbWidth, height: thumbHeight)
          .overlay {
            Image(systemName: "plus").font(.system(size: 16)).foregroundStyle(Palette.dim)
          }

        Text("Add a tab")
          .font(.system(size: 12.5))
          .foregroundStyle(Palette.muted)
          .lineLimit(1)
          .fixedSize()
      }
      .frame(width: thumbWidth, alignment: .leading)
      .opacity(disabled ? 0.5 : 1)
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .disabled(disabled)
  }

  private var idleAfterPill: some View {
    let current = layout.idleAfter ?? FrameRules.server.idleAfter.default
    let text =
      current == 0
      ? "Stays on the dashboard"
      : "\(FrameFormatting.idleLabel(current)) without a touch: back to photos"

    return Menu {
      ForEach(FrameRules.server.idleAfter.choices, id: \.self) { seconds in
        Button {
          guard seconds != current else { return }
          var next = layout
          next.idleAfter = seconds
          let done =
            seconds == 0
            ? "The frame stays on the dashboard."
            : "The frame goes back to photos after \(FrameFormatting.idleLabel(seconds))."
          onLayout(next, done)
        } label: {
          if seconds == current {
            Label(FrameFormatting.idleLabel(seconds), systemImage: "checkmark")
          } else {
            Text(FrameFormatting.idleLabel(seconds))
          }
        }
      }
    } label: {
      Text(text)
        .font(.system(size: 11.5))
        .foregroundStyle(Palette.accent)
        .padding(.horizontal, 9)
        .padding(.vertical, 3)
        .background(Palette.panelDark, in: .capsule)
        .overlay(Capsule().strokeBorder(Palette.accent.opacity(0.45)))
    }
    .menuStyle(.button)
    .buttonStyle(.plain)
    .menuIndicator(.hidden)
    .fixedSize()
    .accessibilityLabel("Back to photos after")
  }

  private func pill(_ text: String) -> some View {
    Text(text)
      .font(.system(size: 11.5))
      .foregroundStyle(Palette.muted)
      .padding(.horizontal, 9)
      .padding(.vertical, 3)
      .background(Palette.panelDark, in: .capsule)
      .overlay(Capsule().strokeBorder(Palette.borderSubtle))
      .fixedSize()
  }

  private func otherScreenButton<Content: View>(
    selected: Bool,
    label: String,
    action: @escaping () -> Void,
    @ViewBuilder content: () -> Content
  ) -> some View {
    Button(action: action) {
      content().contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(label)
    .accessibilityAddTraits(selected ? .isSelected : [])
  }

  private func shotView<Thumb: View, Name: View>(selected: Bool, thumb: Thumb, name: Name) -> some View {
    VStack(alignment: .leading, spacing: 5) {
      thumb
        .frame(width: thumbWidth, height: thumbHeight)
        .overlay(
          RoundedRectangle(cornerRadius: 8)
            .strokeBorder(selected ? Palette.accent : Palette.border, lineWidth: selected ? 2 : 1)
        )

      name
        .font(.system(size: 12.5, weight: selected ? .medium : .regular))
        .foregroundStyle(selected ? Palette.text : Palette.muted)
        .lineLimit(1)
    }
    .frame(width: thumbWidth, alignment: .leading)
  }
}

private struct FrameStripTabItem: View {
  let tab: FrameScreen
  let selected: Bool
  let page: Int
  let thumbWidth: CGFloat
  let thumbHeight: CGFloat
  let onSelect: () -> Void
  let onSelectPage: (Int) -> Void
  let onAddPage: () -> Void
  @State private var hovering = false

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      Button(action: onSelect) {
        VStack(alignment: .leading, spacing: 5) {
          ZStack(alignment: .topTrailing) {
            FrameScreenThumb(
              cards: tab.pages.first?.cards ?? [], header: true, kind: .tab, center: tab.center == true
            )
            .frame(width: thumbWidth, height: thumbHeight)
            .overlay(
              RoundedRectangle(cornerRadius: 8)
                .strokeBorder(selected ? Palette.accent : Palette.border, lineWidth: selected ? 2 : 1)
            )

            Image(systemName: "line.3.horizontal")
              .font(.system(size: 10, weight: .semibold))
              .foregroundStyle(Palette.muted)
              .frame(width: 20, height: 20)
              .background(Palette.bg.opacity(0.75), in: .rect(cornerRadius: 5))
              .padding(4)
              .opacity(hovering ? 1 : 0)
          }

          HStack(spacing: 5) {
            if let icon = tab.icon {
              FrameIconView(name: icon, size: 12.5)
                .foregroundStyle(selected ? Palette.accent : Palette.muted)
            }
            Text(tab.title)
              .font(.system(size: 12.5, weight: selected ? .medium : .regular))
              .foregroundStyle(selected ? Palette.text : Palette.muted)
              .lineLimit(1)
          }
        }
        .frame(width: thumbWidth, alignment: .leading)
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityAddTraits(selected ? .isSelected : [])

      pagesRow
    }
    .onHover { hovering = $0 }
  }

  private var pagesRow: some View {
    HStack(spacing: 4) {
      if tab.pages.count > 1 {
        ForEach(Array(tab.pages.enumerated()), id: \.offset) { at, item in
          let pageOn = selected && page == at

          Button {
            onSelectPage(at)
          } label: {
            ZStack(alignment: .bottomTrailing) {
              FrameScreenThumb(cards: item.cards, header: false, kind: .tab, center: tab.center == true)
                .frame(width: 34, height: 20)
              Text("\(at + 1)")
                .font(.system(size: 9.5, weight: .medium))
                .foregroundStyle(Palette.muted)
                .padding(.trailing, 2)
            }
            .clipShape(.rect(cornerRadius: 4))
            .overlay(
              RoundedRectangle(cornerRadius: 4)
                .strokeBorder(pageOn ? Palette.accent : Palette.borderSubtle, lineWidth: 1)
            )
          }
          .buttonStyle(.plain)
          .accessibilityLabel("\(tab.title), page \(at + 1)")
        }
      }

      if selected, tab.pages.count < FrameRules.server.limits.pages {
        Button(action: onAddPage) {
          Image(systemName: "plus")
            .font(.system(size: 10, weight: .medium))
            .foregroundStyle(Palette.dim)
            .frame(width: 20, height: 20)
            .overlay(
              RoundedRectangle(cornerRadius: 4)
                .strokeBorder(Palette.border, style: StrokeStyle(lineWidth: 1, dash: [3, 3]))
            )
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Add a page to \(tab.title)")
      }
    }
    .frame(height: 20, alignment: .leading)
  }
}
