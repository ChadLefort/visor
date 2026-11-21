import SwiftUI
import TerminalCore
import VisorKit

/// The terminal's bar, on the keyboard while it's up and at the foot of the screen while it's down:
/// the arrow pad and the snippets panel, the keys a phone keyboard hides with Control and Alt held
/// for the next key, paste, dictation, and the keyboard itself.
struct TerminalBar: View {
  @Bindable var session: TerminalSession
  @AppStorage("terminalPad") private var showsPad = false

  static let height: CGFloat = 62

  var body: some View {
    HStack(spacing: 6) {
      BarIcon("Arrow pad", symbol: "arrow.up.and.down.and.arrow.left.and.right", active: showsPad) { showsPad.toggle() }
      BarIcon("Snippets", symbol: "curlybraces", active: session.panelOpen) {
        session.panelOpen.toggle()

        if session.panelOpen { session.hideKeyboard() }
      }

      ScrollView(.horizontal, showsIndicators: false) {
        HStack(spacing: 5) {
          StickyKey(title: "ctrl", state: $session.control)
          StickyKey(title: "alt", state: $session.alt)
          KeyCap("esc") { session.press(.escape) }
          KeyCap("tab") { session.press(.tab) }
          KeyCap("⇤", label: "Shift Tab") { session.press(.tab, [.shift]) }

          if session.selecting {
            ActionKey("Copy", symbol: "doc.on.doc", active: true) { session.copySelection() }
          } else {
            ActionKey("Paste", symbol: "doc.on.clipboard") { session.paste() }
          }

          ActionKey(
            session.listening ? "Stop dictating" : "Dictate", symbol: session.listening ? "mic.fill" : "mic",
            active: session.listening
          ) { session.dictate() }
        }
        .padding(.horizontal, 2)
      }
      // The keys that don't fit fade at the edge, so it reads as something to scroll.
      .mask(
        LinearGradient(
          stops: [.init(color: .black, location: 0.9), .init(color: .clear, location: 1)], startPoint: .leading,
          endPoint: .trailing)
      )

      BarIcon(
        session.keyboardShown ? "Hide keyboard" : "Show keyboard",
        symbol: session.keyboardShown ? "keyboard.chevron.compact.down" : "keyboard"
      ) {
        if session.keyboardShown {
          session.hideKeyboard()
        } else {
          session.panelOpen = false
          session.showKeyboard()
        }
      }
    }
    .padding(.horizontal, 8)
    .padding(.vertical, 6)
    .glassEffect(Palette.glass, in: .capsule)
    .padding(.horizontal, 8)
    .padding(.bottom, 4)
    .frame(height: Self.height, alignment: .bottom)
  }
}

/// A round icon on the bar that turns a pane or the keyboard on and off.
private struct BarIcon: View {
  let title: String
  let symbol: String
  var active = false
  let action: () -> Void

  init(_ title: String, symbol: String, active: Bool = false, action: @escaping () -> Void) {
    self.title = title
    self.symbol = symbol
    self.active = active
    self.action = action
  }

  var body: some View {
    Button(title, systemImage: symbol, action: action)
      .labelStyle(.iconOnly)
      .font(.system(size: 17, weight: .medium))
      .foregroundStyle(active ? Palette.accent : Palette.text)
      .frame(width: 44, height: 40)
      .background(active ? Palette.accentSoft : Palette.panelLight.opacity(0.6), in: .capsule)
      .buttonStyle(.plain)
      .sensoryFeedback(.selection, trigger: active)
  }
}

/// The floating arrow pad: Backspace, the arrows, Return and clear, each repeating while held. Its grip
/// drags it anywhere on the screen, and the lock pins it there.
struct TerminalNavPad: View {
  let session: TerminalSession
  @AppStorage("terminalPadX") private var x = 0.0
  @AppStorage("terminalPadY") private var y = 0.0
  @AppStorage("terminalPadLocked") private var locked = false
  @AppStorage("terminalPad") private var showsPad = false
  @GestureState private var drag = CGSize.zero

  private static let key: CGFloat = 58

  var body: some View {
    VStack(spacing: 6) {
      HStack(spacing: 10) {
        if !locked {
          Capsule().fill(Palette.muted.opacity(0.6)).frame(width: 36, height: 5)
            .frame(width: 80, height: 22)
            .contentShape(.rect)
            .gesture(
              DragGesture()
                .updating($drag) { value, state, _ in state = value.translation }
                .onEnded { value in
                  x += value.translation.width
                  y += value.translation.height
                }
            )
            .accessibilityLabel("Move the arrow pad")
        }

        Button(locked ? "Unlock the pad" : "Lock the pad", systemImage: locked ? "lock.fill" : "lock.open") {
          locked.toggle()
        }
        .labelStyle(.iconOnly)
        .font(.footnote.weight(.semibold))
        .foregroundStyle(locked ? Palette.accent : Palette.muted)
        .frame(width: 30, height: 22)

        Button("Close the pad", systemImage: "xmark") { showsPad = false }
          .labelStyle(.iconOnly)
          .font(.footnote.weight(.semibold))
          .foregroundStyle(Palette.muted)
          .frame(width: 30, height: 22)
      }

      Grid(horizontalSpacing: 6, verticalSpacing: 6) {
        GridRow {
          PadKey("Backspace", symbol: "delete.left") { session.press(.backspace) }
          PadKey("Up", symbol: "chevron.up") { session.press(.up) }
          PadKey("Clear the screen", symbol: "eraser", repeats: false) { session.press(.character("l"), [.control]) }
        }
        GridRow {
          PadKey("Left", symbol: "chevron.left") { session.press(.left) }
          PadKey("Return", symbol: "return", repeats: false) { session.press(.enter) }
          PadKey("Right", symbol: "chevron.right") { session.press(.right) }
        }
        GridRow {
          Color.clear.frame(width: Self.key, height: Self.key)
          PadKey("Down", symbol: "chevron.down") { session.press(.down) }
          Color.clear.frame(width: Self.key, height: Self.key)
        }
      }
    }
    .padding(8)
    .glassEffect(Palette.glass, in: .rect(cornerRadius: 26))
    .offset(x: x + drag.width, y: y + drag.height)
  }

  fileprivate static var size: CGFloat { key }
}

/// A key on the pad, sent again and again while it's held, faster the longer.
private struct PadKey: View {
  let title: String
  let symbol: String
  var repeats = true
  let action: () -> Void
  @State private var held: Task<Void, Never>?

  init(_ title: String, symbol: String, repeats: Bool = true, action: @escaping () -> Void) {
    self.title = title
    self.symbol = symbol
    self.repeats = repeats
    self.action = action
  }

  var body: some View {
    Image(systemName: symbol)
      .font(.system(size: 19, weight: .semibold))
      .foregroundStyle(held == nil ? Palette.text : Palette.accent)
      .frame(width: TerminalNavPad.size, height: TerminalNavPad.size)
      .background(held == nil ? Palette.panelLight.opacity(0.7) : Palette.accentSoft, in: .circle)
      .contentShape(.rect)
      .gesture(
        DragGesture(minimumDistance: 0)
          .onChanged { _ in
            guard held == nil else { return }

            action()
            held = Task {
              guard repeats else { return }

              try? await Task.sleep(for: .milliseconds(380))

              var delay = 110

              while !Task.isCancelled {
                action()
                try? await Task.sleep(for: .milliseconds(delay))
                delay = max(35, delay - 8)
              }
            }
          }
          .onEnded { _ in
            held?.cancel()
            held = nil
          }
      )
      .sensoryFeedback(.impact(weight: .light), trigger: held == nil)
      .accessibilityElement()
      .accessibilityLabel(title)
      .accessibilityAddTraits(.isButton)
      .accessibilityAction { action() }
  }
}

/// Snippets by group as a grid over the foot of the screen, with a number row, adding and editing.
struct TerminalSnippetsPanel: View {
  @Environment(AppModel.self) private var app
  @Bindable var session: TerminalSession
  /// A Rex terminal's workspace, which adds the Rex group.
  var rex: RexWorkspace?
  @State private var snippets = TerminalSnippets.shared
  @AppStorage("terminalSnippetGroup") private var group: TerminalSnippet.Group = .shell
  @State private var adding: TerminalSnippet.Group?

  var body: some View {
    VStack(spacing: 12) {
      HStack(spacing: 6) {
        // The groups by name, as a switch, rather than icons.
        HStack(spacing: 2) {
          ForEach(groups) { item in
            Button(item.title) { group = item }
              .font(.subheadline.weight(.semibold))
              .foregroundStyle(shown == item ? Palette.text : Palette.muted)
              .padding(.horizontal, 12)
              .frame(height: 32)
              .background(shown == item ? Palette.panelLight : .clear, in: .capsule)
          }
        }
        .padding(3)
        .background(Palette.bg.opacity(0.5), in: .capsule)

        Spacer()

        HStack(spacing: 4) {
          if shown != .rex {
            Button("Add a snippet", systemImage: "plus") { adding = group }.frame(width: 36, height: 36)
            Button("Edit snippets", systemImage: "pencil") { session.editingSnippets = true }
              .frame(width: 36, height: 36)
          }
          Button("Close", systemImage: "xmark") { session.panelOpen = false }
            .labelStyle(.iconOnly)
            .frame(width: 36, height: 36)
            .background(Palette.panelLight.opacity(0.7), in: .circle)
        }
        .labelStyle(.iconOnly)
        .font(.system(size: 15, weight: .medium))
        .contentShape(.rect)
      }
      .foregroundStyle(Palette.text)
      .buttonStyle(.plain)
      .padding(.horizontal, 2)

      if shown == .agents { AgentTiles(session: session, rex: rex) }

      if shown == .rex, let rex {
        RexTiles(workspace: rex)
      } else {
        PanelGrid(items: snippets.members(of: shown)) { tile($0) }
      }

      ScrollView(.horizontal, showsIndicators: false) {
        HStack(spacing: 8) {
          ForEach(1...9, id: \.self) { number in
            // In Rex's group the numbers go to a tab, as the owner's prefix and a number do.
            Button("\(number)") {
              if shown == .rex, let rex {
                rex.run(RexAction(.goToTab, index: number), app)
              } else {
                session.send(Array("\(number)".utf8))
              }
            }
            .accessibilityLabel(shown == .rex ? "Tab \(number)" : "\(number)")
            .font(.mono(17, weight: .medium))
            .foregroundStyle(Palette.text)
            .frame(width: 46, height: 44)
            .background(Palette.panelLight.opacity(0.7), in: .rect(cornerRadius: 12))
            .buttonStyle(.plain)
          }
        }
      }
    }
    .padding(14)
    .glassEffect(Palette.glass, in: .rect(cornerRadius: 30))
    .padding(.horizontal, 8)
    .sheet(item: $adding) { group in SnippetsSheet(adding: group) }
    .task { await TerminalAgents.shared.load(app) }
  }

  /// The group on show: Rex's only in a Rex terminal.
  private var shown: TerminalSnippet.Group { group == .rex && rex == nil ? .shell : group }

  private var groups: [TerminalSnippet.Group] {
    rex == nil ? TerminalSnippet.Group.editable : TerminalSnippet.Group.allCases
  }

  private func tile(_ snippet: TerminalSnippet) -> some View {
    Button {
      session.run(snippet)
    } label: {
      PanelTile(title: snippet.name, keys: snippet.shown)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(snippet.name)
    .accessibilityHint(snippet.shown)
  }
}

/// The panel's tiles two to a row. Up to four rows sit as they are; more scroll in four rows' room.
struct PanelGrid<Item: Identifiable, Cell: View>: View {
  let items: [Item]
  @ViewBuilder let cell: (Item) -> Cell

  private static var visibleRows: Int { 4 }

  var body: some View {
    if (items.count + 1) / 2 > Self.visibleRows {
      ScrollView { grid }.frame(height: CGFloat(Self.visibleRows) * (PanelTile.height + 8) - 8)
    } else {
      grid
    }
  }

  private var grid: some View {
    Grid(horizontalSpacing: 8, verticalSpacing: 8) {
      ForEach(Array(stride(from: 0, to: items.count, by: 2)), id: \.self) { start in
        GridRow {
          ForEach(items[start..<min(start + 2, items.count)]) { cell($0) }

          if start + 1 >= items.count { Color.clear.frame(height: 1) }
        }
      }
    }
  }
}

/// One of the panel's actions as a row: a mark, what it does, and the keys it sends, as a key cap.
struct PanelTile: View {
  let title: String
  var keys: String?
  var tint = Palette.text
  var leading: AnyView?

  static let height: CGFloat = 44

  var body: some View {
    HStack(spacing: 8) {
      if let leading { leading.frame(width: 20) }

      Text(title).font(.subheadline.weight(.medium)).foregroundStyle(tint).lineLimit(1).minimumScaleFactor(0.75)

      Spacer(minLength: 4)

      if let keys, !keys.isEmpty {
        Text(keys)
          .font(.mono(12, weight: .semibold))
          .foregroundStyle(Palette.muted)
          .lineLimit(1)
          .minimumScaleFactor(0.7)
          .padding(.horizontal, 6)
          .padding(.vertical, 3)
          .background(Palette.bg.opacity(0.6), in: .rect(cornerRadius: 6))
          .overlay(RoundedRectangle(cornerRadius: 6).stroke(Palette.border, lineWidth: 1))
      }
    }
    .padding(.horizontal, 10)
    .frame(maxWidth: .infinity, minHeight: Self.height, alignment: .leading)
    .background(Palette.panelLight.opacity(0.55), in: .rect(cornerRadius: 12))
    .contentShape(.rect)
  }
}

/// A key that types: Esc, Tab or a symbol.
private struct KeyCap: View {
  let title: String
  var wide = true
  let action: () -> Void

  var label: String?

  init(_ title: String, wide: Bool = true, label: String? = nil, action: @escaping () -> Void) {
    self.title = title
    self.wide = wide
    self.label = label
    self.action = action
  }

  var body: some View {
    Button(action: action) {
      Text(title)
        .font(.mono(wide ? 13 : 16, weight: .medium))
        .foregroundStyle(Palette.text)
        .frame(minWidth: wide ? 42 : 32, minHeight: 38)
        .background(Palette.panelLight, in: .rect(cornerRadius: 9))
    }
    .buttonStyle(.plain)
    .accessibilityLabel(label ?? Self.spoken[title] ?? title)
  }

  private static let spoken = [
    "esc": "Escape", "tab": "Tab", "|": "Pipe", "~": "Tilde", "/": "Slash", "-": "Dash", "_": "Underscore",
    "$": "Dollar", "`": "Backtick",
  ]
}

/// Ctrl or Alt: a tap holds it for the next key, a long press locks it until it's tapped again.
private struct StickyKey: View {
  let title: String
  @Binding var state: TerminalSession.Sticky

  var body: some View {
    Text(title)
      .font(.mono(13, weight: .semibold))
      .foregroundStyle(state == .locked ? Palette.onAccent : state == .once ? Palette.accent : Palette.text)
      .frame(minWidth: 44, minHeight: 38)
      .background(
        state == .locked ? Palette.accent : state == .once ? Palette.accentSoft : Palette.panelLight,
        in: .rect(cornerRadius: 9)
      )
      .overlay {
        if state == .once { RoundedRectangle(cornerRadius: 9).stroke(Palette.accent, lineWidth: 1) }
      }
      .contentShape(.rect)
      .onTapGesture { state = state == .off ? .once : .off }
      .onLongPressGesture(minimumDuration: 0.35) { state = .locked }
      .sensoryFeedback(.selection, trigger: state)
      .accessibilityElement()
      .accessibilityLabel(title == "ctrl" ? "Control" : "Alt")
      .accessibilityValue(state == .locked ? "Locked" : state == .once ? "Held for the next key" : "Off")
      .accessibilityAddTraits(.isButton)
      .accessibilityAction { state = state == .off ? .once : .off }
      .accessibilityAction(named: "Lock") { state = .locked }
  }
}

/// Paste, select, dictate and hide the keyboard.
private struct ActionKey: View {
  let title: String
  let symbol: String
  var active = false
  let action: () -> Void

  init(_ title: String, symbol: String, active: Bool = false, action: @escaping () -> Void) {
    self.title = title
    self.symbol = symbol
    self.active = active
    self.action = action
  }

  var body: some View {
    Button(title, systemImage: symbol, action: action)
      .labelStyle(.iconOnly)
      .font(.system(size: 16, weight: .medium))
      .foregroundStyle(active ? Palette.accent : Palette.text)
      .frame(width: 40, height: 38)
      .background(active ? Palette.accentSoft : .clear, in: .rect(cornerRadius: 9))
      .buttonStyle(.plain)
  }
}
