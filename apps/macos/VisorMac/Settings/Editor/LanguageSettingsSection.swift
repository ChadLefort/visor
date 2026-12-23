import SwiftUI
import VisorKit

struct LanguageSettingsSection: View {
  @Binding var languages: [String: LanguageSetting]
  let seen: [String]

  private var configured: [String] { languages.keys.sorted() }

  private var available: [String] {
    let taken = Set(configured)

    return Array(Set(seen + InAppEditorSettings.usualLanguages)).filter { !taken.contains($0) }.sorted()
  }

  var body: some View {
    Section {
      ForEach(configured, id: \.self) { name in
        LanguageSettingRow(
          name: name,
          setting: Binding(
            get: { languages[name] ?? LanguageSetting() },
            set: { languages[name] = $0 }
          ),
          remove: { languages.removeValue(forKey: name) }
        )
      }

      if !available.isEmpty {
        HStack {
          Menu {
            ForEach(available, id: \.self) { name in
              Button(name) { languages[name] = LanguageSetting() }
            }
          } label: {
            Label("Add a language", systemImage: "plus")
          }
          .menuStyle(.button)
          .buttonStyle(BoardButtonStyle())
          .menuIndicator(.hidden)
          .fixedSize()

          Spacer()
        }
      }
    } header: {
      Text("Languages")
    } footer: {
      Text("Override indentation, word wrap or format on save for a single language.")
    }
  }
}

private enum TriChoice: String, CaseIterable, Hashable {
  case inherit, on, off

  init(_ value: Bool?) {
    switch value {
    case nil: self = .inherit
    case true: self = .on
    case false: self = .off
    }
  }

  var boolValue: Bool? {
    switch self {
    case .inherit: nil
    case .on: true
    case .off: false
    }
  }
}

private struct LanguageSettingRow: View {
  let name: String
  @Binding var setting: LanguageSetting
  let remove: () -> Void
  @State private var widthText = ""

  var body: some View {
    VStack(alignment: .leading, spacing: Space.sm) {
      HStack(spacing: Space.sm) {
        Text(name).font(.system(size: 14.5, weight: .semibold)).foregroundStyle(Palette.text)
        Spacer()
        Button("Remove settings for \(name)", systemImage: "xmark", action: remove)
          .labelStyle(.iconOnly)
          .font(.system(size: 11, weight: .semibold))
          .frame(width: 24, height: 24)
          .buttonStyle(QuietButtonStyle())
          .hint("Remove settings for \(name)")
      }

      HStack(alignment: .top, spacing: Space.md) {
        VStack(alignment: .leading, spacing: Space.xxs) {
          Text("Indent width").font(.system(size: 12)).foregroundStyle(Palette.dim)
          TextField("Indent width", text: $widthText, prompt: Text("Default"))
            .labelsHidden()
            .boardField()
            .frame(width: 84)
            .onChange(of: setting.width, initial: true) { _, next in
              let formatted = next.map(String.init) ?? ""

              if widthText != formatted { widthText = formatted }
            }
            .onChange(of: widthText) { _, text in
              let trimmed = text.trimmingCharacters(in: .whitespaces)

              if trimmed.isEmpty {
                setting.width = nil
              } else if let value = Int(trimmed), InAppEditorSettings.acceptsIndentWidth(value) {
                setting.width = value
              } else {
                setting.width = nil
              }
            }
        }

        choice("Indent with", first: "Tabs", second: "Spaces", value: $setting.tabs)
        choice("Word wrap", first: "On", second: "Off", value: $setting.wrap)
        choice("Format on save", first: "On", second: "Off", value: $setting.format)

        Spacer(minLength: 0)
      }
    }
    .padding(.vertical, Space.xxs)
  }

  private func choice(_ label: String, first: String, second: String, value: Binding<Bool?>) -> some View {
    VStack(alignment: .leading, spacing: Space.xxs) {
      Text(label).font(.system(size: 12)).foregroundStyle(Palette.dim)
      BoardPicker(
        title: label,
        selection: Binding(get: { TriChoice(value.wrappedValue) }, set: { value.wrappedValue = $0.boolValue }),
        choices: [(.inherit, "Default"), (.on, first), (.off, second)]
      )
    }
  }
}
