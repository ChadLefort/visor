import AppKit
import SwiftUI
import VisorKit

struct ThemeDraft: Equatable {
  let id: String
  var name: String
  var light: Bool
  var syntax: String?
  var palette: [String: String]

  init(editing theme: VisorTheme) {
    id = theme.id
    name = theme.name
    light = theme.light
    syntax = theme.syntax
    palette = theme.palette
  }

  init(copying theme: VisorTheme) {
    id = "custom-\(String(Int(Date.now.timeIntervalSince1970 * 1000), radix: 36))"
    name = String("\(theme.name) copy".prefix(ThemeEditorRules.server.maxName))
    light = theme.light
    syntax = theme.syntax
    palette = theme.palette
  }

  var theme: VisorTheme {
    VisorTheme(
      id: id, name: name.trimmingCharacters(in: .whitespaces), scheme: light ? "light" : "dark", syntax: syntax,
      palette: palette)
  }

  var canSave: Bool {
    !name.trimmingCharacters(in: .whitespaces).isEmpty && name.count <= ThemeEditorRules.server.maxName
  }
}

struct ThemeEditor: View {
  @Binding var draft: ThemeDraft
  let saving: Bool
  let save: () -> Void
  let cancel: () -> Void

  private var rules: ThemeEditorRules { .server }

  var body: some View {
    Section {
      LabeledContent("Name") { TextField("Name", text: $draft.name).boardField().labelsHidden().frame(width: 260) }

      LabeledContent("Kind") {
        DeskSegments(label: "Kind", selection: $draft.light, choices: [(false, "Dark"), (true, "Light")])
      }

      LabeledContent("Code colors") {
        BoardPicker(
          title: "Code colors", selection: $draft.syntax,
          choices: rules.syntaxThemes.map { (value: Optional($0.id), name: $0.name) })
      }

      LazyVGrid(columns: [GridItem(.adaptive(minimum: 200), spacing: Space.sm)], spacing: Space.sm) {
        ForEach(rules.paletteLabels) { label in
          PaletteColor(
            label: label.label,
            hex: Binding(get: { draft.palette[label.key] ?? "#000000" }, set: { draft.palette[label.key] = $0 }))
        }
      }
      .padding(.vertical, Space.sm)
      .settingsSpan()

      HStack(spacing: Space.sm) {
        Spacer(minLength: 0)
        Button("Cancel", action: cancel).buttonStyle(BoardButtonStyle())
        Button(saving ? "Saving…" : "Save theme", action: save)
          .buttonStyle(BoardButtonStyle(prominent: true))
          .disabled(!draft.canSave)
      }
      .disabled(saving)
    } header: {
      Text("Edit theme")
    } footer: {
      Text("Visor wears it while you edit.")
    }
  }
}

private struct PaletteColor: View {
  let label: String
  @Binding var hex: String
  @State private var open = false

  var body: some View {
    Button {
      open.toggle()
    } label: {
      HStack(spacing: Space.xs) {
        RoundedRectangle(cornerRadius: 6)
          .fill(Color(hexString: hex) ?? .gray)
          .strokeBorder(Palette.text.opacity(0.2))
          .frame(width: 22, height: 22)
        Text(label).font(.system(size: 13)).foregroundStyle(Palette.text).lineLimit(1)
        Spacer(minLength: Space.xs)
        Text(hex).font(.mono(12)).foregroundStyle(Palette.dim)
      }
      .padding(.horizontal, Space.xs)
      .frame(height: 38)
    }
    .buttonStyle(QuietButtonStyle(selected: open))
    .accessibilityLabel("\(label): \(hex)")
    .anchoredPopover(isPresented: $open, arrowEdge: .bottom) { ColorChannels(label: label, hex: $hex) }
  }
}

private struct ColorChannels: View {
  let label: String
  @Binding var hex: String
  @State private var hue = 0.0
  @State private var saturation = 0.0
  @State private var brightness = 0.0
  @State private var typed = ""

  var body: some View {
    PopoverPanel(width: 300) {
      VStack(alignment: .leading, spacing: Space.md) {
        Text(label).font(.system(size: 14, weight: .semibold)).foregroundStyle(Palette.text)

        channel("Hue", $hue)
        channel("Saturation", $saturation)
        channel("Brightness", $brightness)

        TextField("Hex", text: $typed, prompt: Text(verbatim: "#4ec9b0")).labelsHidden().boardField(mono: true)
          .onChange(of: typed) { if let read = Self.read($1), read != hex { hex = read } }
      }
      .padding(Space.md)
    }
    .onChange(of: hex, initial: true) { sync($1) }
  }

  private func channel(_ name: String, _ value: Binding<Double>) -> some View {
    VStack(alignment: .leading, spacing: Space.xxs) {
      Text(name).font(.system(size: 12.5)).foregroundStyle(Palette.muted)
      BoardSlider(
        value: Binding(
          get: { value.wrappedValue },
          set: {
            value.wrappedValue = $0
            hex = Self.hex(NSColor(hue: hue, saturation: saturation, brightness: brightness, alpha: 1))
          }), range: 0...1, width: nil
      )
      .accessibilityLabel(name)
    }
  }

  // oxlint-disable-next-line visor/comments -- NSColor gives gray no hue
  /// A gray has no hue and black no saturation, so reading a color this drew back would move the other sliders.
  private func sync(_ next: String) {
    if Self.read(typed) != next { typed = next }

    guard next != Self.hex(NSColor(hue: hue, saturation: saturation, brightness: brightness, alpha: 1)),
      let color = Color(hexString: next).flatMap({ NSColor($0).usingColorSpace(.sRGB) })
    else { return }

    hue = color.hueComponent
    saturation = color.saturationComponent
    brightness = color.brightnessComponent
  }

  private static func read(_ typed: String) -> String? {
    let digits = typed.trimmingCharacters(in: .whitespaces).lowercased().drop { $0 == "#" }

    return digits.count == 6 && digits.allSatisfy(\.isHexDigit) ? "#\(digits)" : nil
  }

  private static func hex(_ color: NSColor) -> String {
    let color = color.usingColorSpace(.sRGB) ?? color
    let parts = [color.redComponent, color.greenComponent, color.blueComponent]

    return "#" + parts.map { String(format: "%02x", Int(($0 * 255).rounded())) }.joined()
  }
}
