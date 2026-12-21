import SwiftUI
import VisorKit

struct FrameNameField: View {
  let label: String
  let value: String
  let maxLength: Int
  let onCommit: (String) -> Void
  @State private var draft: String?
  @FocusState private var focused: Bool

  var body: some View {
    let binding = Binding<String>(
      get: { draft ?? value },
      set: { next in draft = String(next.prefix(maxLength)) }
    )

    VStack(alignment: .leading, spacing: 6) {
      Text(label).font(.system(size: 12)).foregroundStyle(Palette.dim)

      TextField(label, text: binding)
        .labelsHidden()
        .textFieldStyle(.plain)
        .font(.system(size: 14))
        .foregroundStyle(Palette.text)
        .padding(.horizontal, 10)
        .frame(height: 36)
        .windowSurface(Palette.bg, in: .rect(cornerRadius: 8))
        .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(focused ? Palette.accent : Palette.border))
        .focused($focused)
        .onSubmit { commit() }
        .onKeyPress(.escape) {
          draft = nil
          focused = false
          return .handled
        }
        .onChange(of: focused) { _, isFocused in
          if !isFocused { commit() }
        }
        .onChange(of: value) { _, _ in draft = nil }
    }
  }

  private func commit() {
    guard let current = draft else { return }
    let trimmed = current.trimmingCharacters(in: .whitespacesAndNewlines)
    draft = nil
    if !trimmed.isEmpty, trimmed != value { onCommit(trimmed) }
  }
}

struct FrameLookSlider: View {
  let label: String
  let value: Int
  let range: ClosedRange<Int>
  let unit: String
  let onDraft: (Int) -> Void
  let onCommit: (Int) -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack {
        Text(label).font(.system(size: 12)).foregroundStyle(Palette.dim)
        Spacer(minLength: 8)
        Text("\(value)\(unit)").font(.mono(12.5)).foregroundStyle(Palette.muted)
      }

      FrameCommitSlider(
        label: label,
        value: value,
        range: range,
        onMove: onDraft,
        onCommit: onCommit
      )
    }
  }
}

struct FrameStepsField: View {
  let value: [Int]?
  let onChange: ([Int]?) -> Void
  @State private var draft: [Int]?

  private static let slots = ["first", "second", "third", "fourth", "fifth"]

  var body: some View {
    let saved = value ?? FrameRules.server.lightSteps
    let shown = draft ?? saved
    let valid = FrameEditor.validLightSteps(shown)

    VStack(alignment: .leading, spacing: 6) {
      HStack {
        Text("Quick brightness").font(.system(size: 12)).foregroundStyle(Palette.dim)
        Spacer(minLength: 8)
        Button("Reset") {
          draft = nil
          onChange(nil)
        }
        .buttonStyle(.plain)
        .font(.system(size: 12))
        .foregroundStyle(value == nil && draft == nil ? Palette.dim : Palette.accent)
        .disabled(value == nil && draft == nil)
      }

      HStack(spacing: 6) {
        ForEach(0..<Self.slots.count, id: \.self) { index in
          let current = index < shown.count ? shown[index] : 0
          StepBox(
            label: "\(Self.slots[index]) step, percent",
            value: current,
            invalid: !valid
          ) { next in
            updateStep(index: index, next: next, shown: shown)
          }
        }
      }

      Text(valid ? "Percent, the taps on the light card." : "Each step is above the one before it.")
        .font(.system(size: 12))
        .foregroundStyle(valid ? Palette.dim : Palette.red)
        .fixedSize(horizontal: false, vertical: true)
    }
  }

  private func updateStep(index: Int, next: Int, shown: [Int]) {
    var updated = shown
    guard updated.indices.contains(index) else { return }
    updated[index] = next

    if FrameEditor.validLightSteps(updated) {
      draft = nil
      onChange(updated)
    } else {
      draft = updated
    }
  }
}

private struct StepBox: View {
  let label: String
  let value: Int
  let invalid: Bool
  let onCommit: (Int) -> Void
  @State private var text = ""
  @FocusState private var focused: Bool

  var body: some View {
    TextField(label, text: $text)
      .labelsHidden()
      .textFieldStyle(.plain)
      .multilineTextAlignment(.center)
      .font(.mono(12.5))
      .foregroundStyle(Palette.text)
      .frame(maxWidth: .infinity, minHeight: 32)
      .windowSurface(Palette.bg, in: .rect(cornerRadius: 8))
      .overlay(
        RoundedRectangle(cornerRadius: 8)
          .strokeBorder(invalid ? Palette.red : focused ? Palette.accent : Palette.border)
      )
      .focused($focused)
      .onSubmit { commit() }
      .onChange(of: focused) { _, isFocused in
        if !isFocused { commit() }
      }
      .onAppear { text = "\(value)" }
      .onChange(of: value) { _, next in
        if !focused { text = "\(next)" }
      }
      .accessibilityLabel(label)
  }

  private func commit() {
    let digits = text.trimmingCharacters(in: CharacterSet.decimalDigits.inverted)
    if let parsed = Int(digits) {
      let clamped = min(max(parsed, 1), 100)
      text = "\(clamped)"
      if clamped != value { onCommit(clamped) }
    } else {
      text = "\(value)"
    }
  }
}

struct FrameRoomIcons: View {
  let layout: FrameLayout
  let tab: FrameScreen
  let catalog: FrameEntityCatalog?
  let onLayout: (FrameLayout, String) -> Void

  var body: some View {
    let rooms = FrameEditor.tabAreas(FrameEditor.tabCards(tab), catalog: catalog, icons: layout.areaIcons)

    if rooms.isEmpty {
      Text("No card on this tab is in a room yet.")
        .font(.system(size: 12))
        .foregroundStyle(Palette.dim)
    } else {
      VStack(alignment: .leading, spacing: 6) {
        Text("Rooms").font(.system(size: 12)).foregroundStyle(Palette.dim)

        VStack(alignment: .leading, spacing: 6) {
          ForEach(rooms) { room in
            let custom = layout.areaIcons?[room.id]

            HStack(spacing: 10) {
              FrameRoomIconButton(roomName: room.name, shownIcon: room.icon, customIcon: custom) { icon in
                onLayout(withAreaIcon(room.id, icon: icon), "Changed \(room.name)'s icon.")
              }

              Text(room.name)
                .font(.system(size: 13))
                .foregroundStyle(Palette.text)
                .lineLimit(1)
                .frame(maxWidth: .infinity, alignment: .leading)

              if custom != nil {
                Button("Use Home Assistant's") {
                  onLayout(withAreaIcon(room.id, icon: nil), "\(room.name) uses Home Assistant's icon.")
                }
                .buttonStyle(.plain)
                .font(.system(size: 11.5))
                .foregroundStyle(Palette.accent)
              }
            }
          }
        }
      }
    }
  }

  private func withAreaIcon(_ area: String, icon: String?) -> FrameLayout {
    var next = layout
    var icons = layout.areaIcons ?? [:]
    if let icon { icons[area] = icon } else { icons.removeValue(forKey: area) }
    next.areaIcons = icons
    return next
  }
}

struct FrameTabPagesList: View {
  let layout: FrameLayout
  let tab: FrameScreen
  let page: Int
  let onPage: (Int) -> Void
  let onLayout: (FrameLayout, String) -> Void
  @State private var reorder = Reorder()

  var body: some View {
    let entries = tab.pages.indices.map { PageEntry(index: $0, page: tab.pages[$0]) }
    let shown = reorder.arranged(entries, id: \.id)

    VStack(alignment: .leading, spacing: 6) {
      Text("Pages").font(.system(size: 12)).foregroundStyle(Palette.dim)

      VStack(alignment: .leading, spacing: 4) {
        ForEach(shown) { entry in
          let selected = entry.index == page
          let only = tab.pages.count <= 1

          HStack(spacing: 8) {
            Image(systemName: "line.3.horizontal")
              .font(.system(size: 11))
              .foregroundStyle(Palette.dim)
              .frame(width: 14)

            FrameScreenThumb(cards: entry.page.cards, header: true, kind: .tab, center: tab.center == true)
              .frame(width: 48, height: 30)

            VStack(alignment: .leading, spacing: 1) {
              Text("Page \(entry.index + 1)").font(.system(size: 13)).foregroundStyle(Palette.text)
              let count = entry.page.cards.count
              Text("\(count) \(count == 1 ? "card" : "cards")")
                .font(.system(size: 11.5))
                .foregroundStyle(Palette.dim)
            }
            .frame(maxWidth: .infinity, alignment: .leading)

            Button {
              onLayout(
                FrameEditor.removePage(layout, screen: tab.id, page: entry.index),
                "Removed page \(entry.index + 1) from \(tab.title)."
              )
              onPage(max(0, min(page, tab.pages.count - 2)))
            } label: {
              Image(systemName: "trash")
                .font(.system(size: 13))
                .foregroundStyle(Palette.muted)
                .frame(width: 30, height: 30)
                .windowSurface(Palette.panelDark, in: .rect(cornerRadius: 8))
                .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Palette.borderSubtle))
            }
            .buttonStyle(.plain)
            .opacity(only ? 0.4 : 1)
            .disabled(only)
            .accessibilityLabel("Remove page \(entry.index + 1)")
          }
          .padding(6)
          .background(selected ? Palette.accent.opacity(0.14) : Color.clear, in: .rect(cornerRadius: 8))
          .contentShape(.rect(cornerRadius: 8))
          .onTapGesture { onPage(entry.index) }
          .reorderItem(entry.id, disabled: only)
        }
      }
      .reorderArea(reorder, order: entries.map(\.id), axis: .vertical) { nextIds in
        let order = nextIds.compactMap(Int.init)
        guard order.count == tab.pages.count, order != Array(tab.pages.indices) else { return }
        onLayout(FrameEditor.orderPages(layout, screen: tab.id, order: order), "Reordered \(tab.title)'s pages.")
        if let movedTo = order.firstIndex(of: page) { onPage(movedTo) }
      }

      Button {
        onLayout(FrameEditor.addPage(layout, screen: tab.id), "Added page \(tab.pages.count + 1) to \(tab.title).")
        onPage(tab.pages.count)
      } label: {
        Label("Add a page", systemImage: "plus")
          .font(.system(size: 13, weight: .medium))
          .foregroundStyle(Palette.text)
      }
      .buttonStyle(BoardButtonStyle())
      .disabled(tab.pages.count >= FrameRules.server.limits.pages)
      .padding(.top, 2)
    }
  }

  private struct PageEntry: Identifiable {
    let index: Int
    let page: FramePage
    var id: String { "\(index)" }
  }
}

struct FrameMoveToPagePicker: View {
  let layout: FrameLayout
  let tab: FrameScreen
  let card: FrameCard
  let page: Int
  let name: String
  let onPage: (Int) -> Void
  let onLayout: (FrameLayout, String) -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      Text("Move to page").font(.system(size: 12)).foregroundStyle(Palette.dim)

      Menu {
        ForEach(tab.pages.indices, id: \.self) { at in
          let moved =
            at == page ? layout : FrameEditor.moveToPage(layout, screen: tab.id, card: card, from: page, to: at)

          Button {
            guard let moved, at != page else { return }
            onLayout(moved, "Moved \(name) to page \(at + 1).")
            onPage(at)
          } label: {
            if at == page {
              Label("Page \(at + 1)", systemImage: "checkmark")
            } else {
              Text("Page \(at + 1)")
            }
          }
          .disabled(moved == nil)
        }
      } label: {
        HStack {
          Text("Page \(page + 1)").font(.system(size: 13.5)).foregroundStyle(Palette.text)
          Spacer(minLength: 0)
          Image(systemName: "chevron.down").font(.system(size: 11, weight: .semibold)).foregroundStyle(Palette.dim)
        }
        .padding(.horizontal, 10)
        .frame(height: 36)
        .windowSurface(Palette.bg, in: .rect(cornerRadius: 8))
        .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Palette.border))
      }
      .menuStyle(.button)
      .buttonStyle(.plain)
      .menuIndicator(.hidden)
    }
  }
}
