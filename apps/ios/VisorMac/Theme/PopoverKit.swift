import SwiftUI

enum PopoverWidth {
  static let short: CGFloat = 300
  static let rich: CGFloat = 400
  // oxlint-disable-next-line visor/comments -- the system popover corner radius on macOS
  /// The system popover's corner.
  static let radius: CGFloat = 18
}

enum PopoverSurface {
  static var fill: Color { Palette.panelLight.opacity(WindowLook.shared.glass == .solid ? 1 : 0.95) }

  static var edge: some View {
    RoundedRectangle(cornerRadius: PopoverWidth.radius)
      .strokeBorder(
        LinearGradient(
          colors: [Palette.text.opacity(0.2), Palette.text.opacity(0.12)], startPoint: .top,
          endPoint: UnitPoint(x: 0.5, y: 0.12))
      )
      .allowsHitTesting(false)
  }
}

struct PopoverPanel<Content: View>: View {
  var width = PopoverWidth.short
  var maxHeight: CGFloat = 560
  @ViewBuilder let content: Content

  var body: some View {
    // oxlint-disable-next-line visor/comments -- SwiftUI ScrollView ideal height is its content height
    // A scroll view's ideal height is its content's, so the panel hugs short content and scrolls long content.
    ScrollView {
      VStack(alignment: .leading, spacing: 0) { content }.padding(Space.xs)
    }
    .scrollBounceBehavior(.basedOnSize)
    .frame(width: width)
    .frame(maxHeight: maxHeight)
    .fixedSize(horizontal: false, vertical: true)
    // oxlint-disable-next-line visor/comments -- NSPopover clips content and draws its own edge
    // The system popover clips its content to its own 18 pt glass shape and draws the edge, arrow and shadow; an edge
    // of ours would sit inside the system's as a second line.
    .background(PopoverSurface.fill)
  }
}

struct PopoverSearchField: View {
  let prompt: String
  @Binding var text: String
  var width = PopoverWidth.rich
  @FocusState private var typing: Bool

  var body: some View {
    HStack(spacing: Space.xs) {
      Image(systemName: "magnifyingglass").font(.system(size: 12.5)).foregroundStyle(Palette.dim)
      TextField(prompt, text: $text).textFieldStyle(.plain).font(.system(size: 13.5)).focused($typing)

      if !text.isEmpty {
        Button("Clear", systemImage: "xmark.circle.fill") { text = "" }
          .labelStyle(.iconOnly).buttonStyle(.plain).foregroundStyle(Palette.dim)
      }
    }
    .searchGlass()
    .padding([.horizontal, .top], Space.xs)
    .padding(.bottom, Space.xxs)
    .frame(width: width)
    .background(PopoverSurface.fill)
    .task { typing = true }
  }
}

struct PopoverHeading<Trailing: View>: View {
  let title: String
  var note: String?
  @ViewBuilder let trailing: Trailing

  init(_ title: String, note: String? = nil, @ViewBuilder trailing: () -> Trailing) {
    self.title = title
    self.note = note
    self.trailing = trailing()
  }

  var body: some View {
    HStack(spacing: Space.xs) {
      Text(title).sectionLabel()
      Spacer(minLength: 0)
      if let note { Text(note).font(.system(size: 12)).foregroundStyle(Palette.dim).lineLimit(1) }
      trailing
    }
    .padding(.horizontal, Space.sm)
    .padding(.top, Space.xs)
    .padding(.bottom, 6)
  }
}

extension PopoverHeading where Trailing == EmptyView {
  init(_ title: String, note: String? = nil) {
    self.init(title, note: note) { EmptyView() }
  }
}
struct PopoverRow<Lead: View, Trailing: View>: View {
  let title: String
  var detail: String?
  var selected = false
  var highlighted = false
  let action: () -> Void
  @ViewBuilder let lead: Lead
  @ViewBuilder let trailing: Trailing
  @State private var hovering = false

  init(
    _ title: String, detail: String? = nil, selected: Bool = false, highlighted: Bool = false,
    action: @escaping () -> Void, @ViewBuilder lead: () -> Lead, @ViewBuilder trailing: () -> Trailing
  ) {
    self.title = title
    self.detail = detail
    self.selected = selected
    self.highlighted = highlighted
    self.action = action
    self.lead = lead()
    self.trailing = trailing()
  }

  var body: some View {
    Button(action: action) {
      HStack(spacing: Space.sm) {
        lead.frame(width: 20)

        VStack(alignment: .leading, spacing: 2) {
          Text(title).font(.system(size: 14)).foregroundStyle(Palette.text)
          if let detail { Text(detail).font(.system(size: 12)).foregroundStyle(Palette.dim) }
        }
        .lineLimit(1)
        .frame(maxWidth: .infinity, alignment: .leading)

        trailing

        if selected {
          Image(systemName: "checkmark").font(.system(size: 12, weight: .semibold)).foregroundStyle(Palette.accent)
        }
      }
      .padding(.horizontal, Space.sm)
      .frame(minHeight: detail == nil ? 40 : 50)
      .background {
        RoundedRectangle(cornerRadius: Space.rowRadius).fill(fill).animation(DeskMotion.hover, value: fill)
      }
      .contentShape(.rect(cornerRadius: Space.rowRadius))
    }
    .buttonStyle(.plain)
    .onHover { hovering = $0 }
    .accessibilityAddTraits(selected ? .isSelected : [])
  }

  private var fill: Color {
    if selected { return Palette.accent.opacity(0.16) }

    return Palette.text.opacity(highlighted || hovering ? 0.05 : 0)
  }
}

extension PopoverRow where Lead == EmptyView, Trailing == EmptyView {
  init(
    _ title: String, detail: String? = nil, selected: Bool = false, highlighted: Bool = false,
    action: @escaping () -> Void
  ) {
    self.init(title, detail: detail, selected: selected, highlighted: highlighted, action: action) {
      EmptyView()
    } trailing: {
      EmptyView()
    }
  }
}

extension PopoverRow where Trailing == EmptyView {
  init(
    _ title: String, detail: String? = nil, selected: Bool = false, highlighted: Bool = false,
    action: @escaping () -> Void, @ViewBuilder lead: () -> Lead
  ) {
    self.init(title, detail: detail, selected: selected, highlighted: highlighted, action: action, lead: lead) {
      EmptyView()
    }
  }
}

struct PopoverSeparator: View {
  var body: some View {
    Rectangle().fill(Palette.text.opacity(0.08)).frame(height: 1).padding(.horizontal, 10).padding(.vertical, 6)
  }
}

struct PopoverNote: View {
  let text: String

  init(_ text: String) { self.text = text }

  var body: some View {
    Text(text)
      .font(.system(size: 12))
      .foregroundStyle(Palette.dim)
      .lineSpacing(3)
      .fixedSize(horizontal: false, vertical: true)
      .padding(.horizontal, Space.sm)
      .padding(.top, Space.xxs)
      .padding(.bottom, Space.xs)
  }
}

struct PopoverMeter: View {
  let label: String
  let value: String
  let fraction: Double
  var tint = Palette.accent
  var reset: String?

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(alignment: .firstTextBaseline) {
        Text(label).font(.system(size: 14)).foregroundStyle(Palette.text)
        Spacer(minLength: Space.xs)
        Text(value).font(.mono(13, weight: .semibold)).foregroundStyle(tint)
      }

      Capsule()
        .fill(Palette.text.opacity(0.08))
        .frame(height: 6)
        .overlay(alignment: .leading) {
          GeometryReader { bar in
            Capsule().fill(tint).frame(width: bar.size.width * min(max(fraction, 0), 1))
          }
        }
        .padding(.top, Space.xs)

      if let reset {
        Label(reset, systemImage: "arrow.clockwise")
          .font(.system(size: 12))
          .foregroundStyle(Palette.dim)
          .labelStyle(PopoverResetLabel())
          .padding(.top, 6)
      }
    }
    .padding(.horizontal, Space.sm)
    .padding(.top, Space.xs)
    .padding(.bottom, 10)
    .accessibilityElement(children: .combine)
  }
}

private struct PopoverResetLabel: LabelStyle {
  func makeBody(configuration: Configuration) -> some View {
    HStack(spacing: 6) {
      configuration.icon.font(.system(size: 10))
      configuration.title
    }
  }
}

extension View {
  func popoverKeys<ID: Hashable>(_ ids: [ID], highlighted: Binding<ID?>, choose: @escaping (ID) -> Void) -> some View {
    modifier(PopoverKeys(ids: ids, highlighted: highlighted, choose: choose))
  }
}

private struct PopoverKeys<ID: Hashable>: ViewModifier {
  let ids: [ID]
  @Binding var highlighted: ID?
  let choose: (ID) -> Void
  @FocusState private var focused: Bool

  func body(content: Content) -> some View {
    content
      .focusable()
      .focusEffectDisabled()
      .focused($focused)
      .onAppear { focused = true }
      .onKeyPress(.downArrow) { step(1) }
      .onKeyPress(.upArrow) { step(-1) }
      .onKeyPress(.return) {
        guard let highlighted else { return .ignored }

        choose(highlighted)

        return .handled
      }
  }

  private func step(_ by: Int) -> KeyPress.Result {
    guard !ids.isEmpty else { return .ignored }

    let at = highlighted.flatMap(ids.firstIndex(of:)) ?? (by > 0 ? -1 : ids.count)

    highlighted = ids[min(max(at + by, 0), ids.count - 1)]

    return .handled
  }
}
